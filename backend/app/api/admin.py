"""ClipForge AI - Secure Admin Dashboard, User Management & Platform Analytics API."""
from collections import defaultdict
from contextlib import closing
from datetime import datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.api.auth import (
    get_current_admin,
    get_sessions_db,
    get_users_db,
)
from app.core.config import settings
from app.core.database import (
    _LOCAL_TZ,
    _connect,
    _parse_dt_utc,
    get_admin_audit_logs,
    get_auth_events,
    get_credit_transactions,
    init_db,
    record_admin_audit,
    record_credit_transaction,
    revoke_user_sessions,
    upsert_user,
)
from app.core.plans import PLANS
from app.schemas.schemas import AdminUserUpdateRequest

router = APIRouter()


def _client_ip(request: Request) -> str:
    return (request.client.host if request.client else "") or ""


def _local_day(dt_utc: Optional[datetime]) -> Optional[str]:
    if not dt_utc:
        return None
    return dt_utc.astimezone(_LOCAL_TZ).date().isoformat()


def _local_month(dt_utc: Optional[datetime]) -> Optional[str]:
    if not dt_utc:
        return None
    return dt_utc.astimezone(_LOCAL_TZ).strftime("%Y-%m")


def _collect_platform_snapshot() -> Dict[str, Any]:
    """Read real persisted users, sessions, auth events, videos & clips from SQLite."""
    init_db()
    now_utc = datetime.now(timezone.utc)
    local_now = now_utc.astimezone(_LOCAL_TZ)
    today_date = local_now.date()
    today_start_utc = datetime.combine(today_date, time.min, tzinfo=_LOCAL_TZ).astimezone(timezone.utc)
    month_start_utc = datetime(local_now.year, local_now.month, 1, tzinfo=_LOCAL_TZ).astimezone(timezone.utc)

    active_window_sec = int(getattr(settings, "ACTIVE_USER_WINDOW_SECONDS", 300) or 300)
    cutoff_active_now = now_utc - timedelta(seconds=active_window_sec)
    cutoff_7d = now_utc - timedelta(days=7)
    cutoff_30d = now_utc - timedelta(days=30)
    cutoff_60d = now_utc - timedelta(days=60)

    with closing(_connect()) as conn:
        user_rows = conn.execute("SELECT * FROM users").fetchall()
        session_rows = conn.execute("SELECT user_id, created_at, expires_at, last_active_at, revoked_at FROM sessions").fetchall()
        event_rows = conn.execute("SELECT user_id, event_type, created_at FROM auth_events").fetchall()
        video_rows = conn.execute("SELECT id, user_id, status, created_at FROM videos").fetchall()
        clip_rows = conn.execute("SELECT id, project_id, user_id, created_at FROM clips").fetchall()

    video_counts_by_user: Dict[str, int] = defaultdict(int)
    video_owner: Dict[str, str] = {}
    for v in video_rows:
        uid = v["user_id"] or ""
        video_owner[v["id"]] = uid
        if uid:
            video_counts_by_user[uid] += 1

    clip_counts_by_user: Dict[str, int] = defaultdict(int)
    for c in clip_rows:
        uid = c["user_id"] or video_owner.get(c["project_id"], "")
        if uid:
            clip_counts_by_user[uid] += 1

    active_sessions_by_user: Dict[str, int] = defaultdict(int)
    session_latest_active: Dict[str, datetime] = {}
    session_counts_by_user: Dict[str, int] = defaultdict(int)
    login_event_days_by_user: Dict[str, set] = defaultdict(set)
    activity_timestamps_by_user: Dict[str, List[datetime]] = defaultdict(list)

    for s in session_rows:
        uid = s["user_id"]
        if not uid:
            continue
        session_counts_by_user[uid] += 1
        c_dt = _parse_dt_utc(s["created_at"])
        la_dt = _parse_dt_utc(s["last_active_at"] if "last_active_at" in s.keys() else None)
        exp_dt = _parse_dt_utc(s["expires_at"])
        rev_at = s["revoked_at"] if "revoked_at" in s.keys() else None

        if c_dt:
            activity_timestamps_by_user[uid].append(c_dt)
        if la_dt:
            activity_timestamps_by_user[uid].append(la_dt)
            if uid not in session_latest_active or la_dt > session_latest_active[uid]:
                session_latest_active[uid] = la_dt

        if not rev_at and exp_dt and exp_dt > now_utc:
            active_sessions_by_user[uid] += 1
            if c_dt and (uid not in session_latest_active or c_dt > session_latest_active[uid]):
                session_latest_active[uid] = c_dt

    login_events: List[Tuple[str, datetime]] = []
    for e in event_rows:
        uid = e["user_id"]
        et = e["event_type"]
        e_dt = _parse_dt_utc(e["created_at"])
        if not uid or not e_dt or et == "login_blocked":
            continue
        activity_timestamps_by_user[uid].append(e_dt)
        if et == "login":
            login_events.append((uid, e_dt))
            d_str = _local_day(e_dt)
            if d_str:
                login_event_days_by_user[uid].add(d_str)

    # Supplement daily login series cleanly with historical pre-migration sessions not duplicated in auth_events
    for s in session_rows:
        uid = s["user_id"]
        c_dt = _parse_dt_utc(s["created_at"])
        d_str = _local_day(c_dt)
        if uid and c_dt and d_str and d_str not in login_event_days_by_user.get(uid, set()):
            login_events.append((uid, c_dt))

    for v in video_rows:
        uid = v["user_id"]
        v_dt = _parse_dt_utc(v["created_at"])
        if uid and v_dt:
            activity_timestamps_by_user[uid].append(v_dt)

    for c in clip_rows:
        uid = c["user_id"] or video_owner.get(c["project_id"], "")
        c_dt = _parse_dt_utc(c["created_at"])
        if uid and c_dt:
            activity_timestamps_by_user[uid].append(c_dt)

    # Build sanitized per-user view (never include password_hash or tokens!)
    users_list: List[Dict[str, Any]] = []
    logged_in_users = 0
    currently_active_users = 0
    active_today = 0
    active_7d = 0
    active_30d = 0
    registrations_today = 0
    registrations_this_month = 0
    reg_last_30d = 0
    reg_prev_30d = 0
    suspended_users = 0
    admin_users = 0
    total_logins = 0
    plan_counts: Dict[str, int] = defaultdict(int)

    for r in user_rows:
        uid = r["id"]
        created_dt = _parse_dt_utc(r["created_at"])
        last_login_dt = _parse_dt_utc(r["last_login_at"] if "last_login_at" in r.keys() else None)
        last_active_dt = _parse_dt_utc(r["last_active_at"] if "last_active_at" in r.keys() else None)
        if created_dt:
            activity_timestamps_by_user[uid].append(created_dt)
        if last_login_dt:
            activity_timestamps_by_user[uid].append(last_login_dt)
        if last_active_dt:
            activity_timestamps_by_user[uid].append(last_active_dt)

        all_ts = activity_timestamps_by_user.get(uid, [])
        latest_active = max(all_ts) if all_ts else (last_active_dt or last_login_dt or created_dt)

        login_count = int(r["login_count"] if "login_count" in r.keys() and r["login_count"] is not None else 0)
        if login_count == 0 and session_counts_by_user[uid] > 0:
            login_count = session_counts_by_user[uid]

        status_val = (r["status"] if "status" in r.keys() and r["status"] else "active").lower()
        role_val = (r["role"] if "role" in r.keys() and r["role"] else "user").lower()
        plan_val = (r["plan"] or "free").lower()

        active_sess_cnt = active_sessions_by_user[uid] if status_val == "active" else 0
        sess_recent_dt = session_latest_active.get(uid)
        live_last_active = max(x for x in (last_active_dt, sess_recent_dt) if x is not None) if (last_active_dt or sess_recent_dt) else None
        is_currently_active = bool(
            status_val == "active"
            and active_sess_cnt > 0
            and live_last_active is not None
            and live_last_active >= cutoff_active_now
        )

        if login_count > 0 or last_login_dt is not None:
            logged_in_users += 1
        if is_currently_active:
            currently_active_users += 1
        if latest_active and latest_active >= today_start_utc:
            active_today += 1
        if latest_active and latest_active >= cutoff_7d:
            active_7d += 1
        if latest_active and latest_active >= cutoff_30d:
            active_30d += 1

        if created_dt:
            if created_dt >= today_start_utc:
                registrations_today += 1
            if created_dt >= month_start_utc:
                registrations_this_month += 1
            if created_dt >= cutoff_30d:
                reg_last_30d += 1
            elif created_dt >= cutoff_60d:
                reg_prev_30d += 1

        if status_val == "suspended":
            suspended_users += 1
        if role_val == "admin":
            admin_users += 1

        total_logins += login_count
        plan_counts[plan_val] += 1

        v_cnt = max(video_counts_by_user[uid], int(r["videos_processed"] or 0))
        c_cnt = max(clip_counts_by_user[uid], int(r["clips_generated"] or 0))

        users_list.append(
            {
                "id": uid,
                "full_name": r["full_name"] or "",
                "email": r["email"],
                "avatar_url": r["avatar_url"] or "",
                "plan": plan_val,
                "role": role_val,
                "status": status_val,
                "credits": int(r["credits"] or 0),
                "login_count": login_count,
                "videos_count": video_counts_by_user[uid],
                "clips_count": clip_counts_by_user[uid],
                "videos_processed": v_cnt,
                "clips_generated": c_cnt,
                "active_sessions": active_sess_cnt,
                "is_currently_active": is_currently_active,
                "created_at": created_dt.isoformat() if created_dt else None,
                "last_login_at": last_login_dt.isoformat() if last_login_dt else None,
                "last_active_at": latest_active.isoformat() if latest_active else None,
            }
        )

    if reg_prev_30d > 0:
        growth_pct = round(((reg_last_30d - reg_prev_30d) / reg_prev_30d) * 100.0, 1)
    elif reg_last_30d > 0:
        growth_pct = 100.0
    else:
        growth_pct = 0.0

    overview = {
        "total_users": len(users_list),
        "logged_in_users": logged_in_users,
        "currently_active_users": currently_active_users,
        "active_today": active_today,
        "active_7d": active_7d,
        "active_30d": active_30d,
        "registrations_today": registrations_today,
        "registrations_this_month": registrations_this_month,
        "registrations_last_30d": reg_last_30d,
        "registrations_prev_30d": reg_prev_30d,
        "user_growth_pct": growth_pct,
        "total_logins": total_logins,
        "suspended_users": suspended_users,
        "admin_users": admin_users,
        "active_sessions_count": sum(active_sessions_by_user.values()),
        "total_videos_processed": len(video_rows),
        "completed_videos": sum(1 for v in video_rows if (v["status"] or "") == "completed"),
        "total_clips_generated": len(clip_rows),
        "active_window_minutes": max(1, round(active_window_sec / 60)),
        "active_definition": f"Users with an unrevoked session active within the last {max(1, round(active_window_sec / 60))} minutes",
        "generated_at": now_utc.isoformat(),
    }

    return {
        "overview": overview,
        "users": users_list,
        "plan_counts": dict(plan_counts),
        "activity_timestamps_by_user": activity_timestamps_by_user,
        "login_events": login_events,
        "video_rows": video_rows,
        "clip_rows": clip_rows,
        "today_date": today_date,
        "local_now": local_now,
    }


@router.get("/overview")
async def admin_overview(admin: dict = Depends(get_current_admin)):
    """Return executive Admin KPI summary and recent auth telemetry."""
    snap = _collect_platform_snapshot()
    return {
        "kpis": snap["overview"],
        "recent_activity": get_auth_events(limit=20),
    }


@router.get("/analytics")
async def admin_analytics(
    days: int = Query(default=30, ge=7, le=90),
    admin: dict = Depends(get_current_admin),
):
    """Return real daily and monthly time-series analytics grounded in SQLite records."""
    snap = _collect_platform_snapshot()
    today_date = snap["today_date"]
    local_now = snap["local_now"]

    reg_by_day: Dict[str, int] = defaultdict(int)
    reg_by_month: Dict[str, int] = defaultdict(int)
    for u in snap["users"]:
        c_dt = _parse_dt_utc(u["created_at"])
        if c_dt:
            d = _local_day(c_dt)
            m = _local_month(c_dt)
            if d:
                reg_by_day[d] += 1
            if m:
                reg_by_month[m] += 1

    active_by_day: Dict[str, set] = defaultdict(set)
    active_by_month: Dict[str, set] = defaultdict(set)
    for uid, ts_list in snap["activity_timestamps_by_user"].items():
        for ts in ts_list:
            d = _local_day(ts)
            m = _local_month(ts)
            if d:
                active_by_day[d].add(uid)
            if m:
                active_by_month[m].add(uid)

    logins_by_day: Dict[str, int] = defaultdict(int)
    logins_by_month: Dict[str, int] = defaultdict(int)
    for _, ts in snap["login_events"]:
        d = _local_day(ts)
        m = _local_month(ts)
        if d:
            logins_by_day[d] += 1
        if m:
            logins_by_month[m] += 1

    videos_by_month: Dict[str, int] = defaultdict(int)
    for v in snap["video_rows"]:
        v_dt = _parse_dt_utc(v["created_at"])
        if v_dt:
            m = _local_month(v_dt)
            if m:
                videos_by_month[m] += 1

    clips_by_month: Dict[str, int] = defaultdict(int)
    for c in snap["clip_rows"]:
        c_dt = _parse_dt_utc(c["created_at"])
        if c_dt:
            m = _local_month(c_dt)
            if m:
                clips_by_month[m] += 1

    daily_series = []
    for offset in range(days - 1, -1, -1):
        day_obj = today_date - timedelta(days=offset)
        d_key = day_obj.isoformat()
        daily_series.append(
            {
                "date": d_key,
                "label": day_obj.strftime("%b %d"),
                "registrations": reg_by_day.get(d_key, 0),
                "active_users": len(active_by_day.get(d_key, set())),
                "logins": logins_by_day.get(d_key, 0),
            }
        )

    # Last 6 calendar months including current month
    monthly_series = []
    year, month = local_now.year, local_now.month
    months_ordered = []
    for _ in range(6):
        months_ordered.append((year, month))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    for y, m_num in reversed(months_ordered):
        m_key = f"{y:04d}-{m_num:02d}"
        m_label = datetime(y, m_num, 1).strftime("%b %Y")
        monthly_series.append(
            {
                "month": m_key,
                "label": m_label,
                "active_users": len(active_by_month.get(m_key, set())),
                "registrations": reg_by_month.get(m_key, 0),
                "logins": logins_by_month.get(m_key, 0),
                "videos": videos_by_month.get(m_key, 0),
                "clips": clips_by_month.get(m_key, 0),
            }
        )

    plan_breakdown = [
        {"plan": p, "count": snap["plan_counts"].get(p, 0)}
        for p in ("free", "pro", "business")
    ]
    for p, cnt in snap["plan_counts"].items():
        if p not in ("free", "pro", "business"):
            plan_breakdown.append({"plan": p, "count": cnt})

    most_active_users = sorted(
        snap["users"],
        key=lambda u: (
            u["clips_count"] * 3 + u["videos_count"] * 2 + u["login_count"],
            u["last_active_at"] or "",
        ),
        reverse=True,
    )[:10]

    return {
        "kpis": snap["overview"],
        "days": days,
        "daily_series": daily_series,
        "monthly_series": monthly_series,
        "plan_breakdown": plan_breakdown,
        "most_active_users": most_active_users,
    }


@router.get("/users")
async def admin_list_users(
    search: Optional[str] = None,
    status: Optional[str] = None,
    plan: Optional[str] = None,
    role: Optional[str] = None,
    sort_by: str = Query(default="created_at"),
    sort_dir: str = Query(default="desc"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    admin: dict = Depends(get_current_admin),
):
    """Search, filter, and sort all platform users cleanly."""
    snap = _collect_platform_snapshot()
    items = snap["users"]

    if search:
        q = search.strip().lower()
        items = [
            u for u in items
            if q in (u["full_name"] or "").lower() or q in (u["email"] or "").lower()
        ]
    if status and status != "all":
        st = status.strip().lower()
        items = [u for u in items if u["status"] == st]
    if plan and plan != "all":
        pl = plan.strip().lower()
        items = [u for u in items if u["plan"] == pl]
    if role and role != "all":
        rl = role.strip().lower()
        items = [u for u in items if u["role"] == rl]

    allowed_sorts = {
        "full_name": lambda u: (u["full_name"] or "").lower(),
        "email": lambda u: (u["email"] or "").lower(),
        "created_at": lambda u: u["created_at"] or "",
        "last_login_at": lambda u: u["last_login_at"] or "",
        "last_active_at": lambda u: u["last_active_at"] or "",
        "login_count": lambda u: u["login_count"],
        "videos_count": lambda u: u["videos_count"],
        "clips_count": lambda u: u["clips_count"],
        "credits": lambda u: u["credits"],
        "plan": lambda u: u["plan"],
        "status": lambda u: u["status"],
    }
    key_fn = allowed_sorts.get(sort_by, allowed_sorts["created_at"])
    reverse = sort_dir.lower() != "asc"
    items.sort(key=key_fn, reverse=reverse)

    total = len(items)
    return {
        "users": items[skip:skip + limit],
        "total": total,
        "summary": {
            "active": sum(1 for u in snap["users"] if u["status"] == "active"),
            "suspended": sum(1 for u in snap["users"] if u["status"] == "suspended"),
            "currently_active": snap["overview"]["currently_active_users"],
            "admins": snap["overview"]["admin_users"],
        },
    }


@router.get("/users/{user_id}")
async def admin_get_user_detail(
    user_id: str,
    admin: dict = Depends(get_current_admin),
):
    """Inspect single user profile summary, real auth event timeline, and credit history."""
    snap = _collect_platform_snapshot()
    match = next((u for u in snap["users"] if u["id"] == user_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="User not found")
    return {
        "user": match,
        "events": get_auth_events(limit=30, user_id=user_id),
        "credit_transactions": get_credit_transactions(user_id, limit=20),
    }


@router.patch("/users/{user_id}")
async def admin_update_user(
    user_id: str,
    data: AdminUserUpdateRequest,
    request: Request,
    admin: dict = Depends(get_current_admin),
):
    """Update user status, role, plan, or credits with audit logging & self-lockout guards."""
    users_db = get_users_db()
    sessions_db = get_sessions_db()
    target = next((u for u in users_db.values() if u["id"] == user_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    changes: Dict[str, Any] = {}
    ip = _client_ip(request)

    if data.status is not None:
        new_status = data.status.strip().lower()
        if new_status not in ("active", "suspended"):
            raise HTTPException(status_code=400, detail="Status must be 'active' or 'suspended'")
        if target["id"] == admin["id"] and new_status == "suspended":
            raise HTTPException(status_code=400, detail="You cannot suspend your own admin account")
        if new_status != (target.get("status") or "active"):
            changes["status"] = {"from": target.get("status", "active"), "to": new_status}
            target["status"] = new_status
            if new_status == "suspended":
                revoked = revoke_user_sessions(user_id)
                for tok in [t for t, u in sessions_db.items() if u.get("id") == user_id]:
                    sessions_db.pop(tok, None)
                changes["revoked_sessions"] = revoked

    if data.role is not None:
        new_role = data.role.strip().lower()
        if new_role not in ("user", "admin"):
            raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'")
        if target["id"] == admin["id"] and new_role != "admin":
            raise HTTPException(status_code=400, detail="You cannot remove your own admin role")
        if (target.get("role") or "user") == "admin" and new_role != "admin":
            other_admins = [
                u for u in users_db.values()
                if u["id"] != user_id and (u.get("role") or "user") == "admin" and (u.get("status") or "active") == "active"
            ]
            if not other_admins:
                raise HTTPException(status_code=400, detail="Cannot demote the last active administrator")
        if new_role != (target.get("role") or "user"):
            changes["role"] = {"from": target.get("role", "user"), "to": new_role}
            target["role"] = new_role

    if data.plan is not None:
        new_plan = data.plan.strip().lower()
        if new_plan not in PLANS:
            raise HTTPException(status_code=400, detail=f"Unsupported plan: {data.plan}")
        if new_plan != (target.get("plan") or "free").lower():
            changes["plan"] = {"from": target.get("plan", "free"), "to": new_plan}
            target["plan"] = new_plan

    if data.full_name is not None:
        cleaned = data.full_name.strip()
        if cleaned != (target.get("full_name") or ""):
            changes["full_name"] = {"from": target.get("full_name", ""), "to": cleaned}
            target["full_name"] = cleaned

    if data.credits_delta is not None and data.credits_delta != 0:
        old_credits = int(target.get("credits", 0))
        new_credits = max(0, old_credits + int(data.credits_delta))
        actual_delta = new_credits - old_credits
        target["credits"] = new_credits
        changes["credits"] = {"from": old_credits, "to": new_credits, "delta": actual_delta}
        if actual_delta != 0:
            record_credit_transaction(
                user_id,
                actual_delta,
                new_credits,
                f"Admin credit adjustment by {admin.get('email', 'admin')}",
            )

    if changes:
        upsert_user(target)
        record_admin_audit(
            admin_user_id=admin["id"],
            admin_email=admin["email"],
            action="admin_update_user",
            target_user_id=target["id"],
            target_email=target["email"],
            details=changes,
            ip_address=ip,
        )

    snap = _collect_platform_snapshot()
    updated_summary = next((u for u in snap["users"] if u["id"] == user_id), None)
    return {"message": "User updated", "changes": changes, "user": updated_summary}


@router.post("/users/{user_id}/revoke-sessions")
async def admin_revoke_user_sessions(
    user_id: str,
    request: Request,
    admin: dict = Depends(get_current_admin),
):
    """Force sign out all active sessions for a specific user (audited)."""
    users_db = get_users_db()
    sessions_db = get_sessions_db()
    target = next((u for u in users_db.values() if u["id"] == user_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target["id"] == admin["id"]:
        raise HTTPException(status_code=400, detail="Use standard logout to end your own session")

    revoked_db = revoke_user_sessions(user_id)
    revoked_mem = 0
    for tok in [t for t, u in sessions_db.items() if u.get("id") == user_id]:
        sessions_db.pop(tok, None)
        revoked_mem += 1

    count = max(revoked_db, revoked_mem)
    record_admin_audit(
        admin_user_id=admin["id"],
        admin_email=admin["email"],
        action="admin_revoke_sessions",
        target_user_id=target["id"],
        target_email=target["email"],
        details={"revoked_sessions": count},
        ip_address=_client_ip(request),
    )
    return {"message": f"Revoked {count} active session(s)", "revoked_count": count}


@router.get("/activity")
async def admin_activity_feed(
    limit: int = Query(default=60, ge=1, le=200),
    user_id: Optional[str] = None,
    admin: dict = Depends(get_current_admin),
):
    """List recent real authentication & session events."""
    return {"events": get_auth_events(limit=limit, user_id=user_id)}


@router.get("/audit-logs")
async def admin_audit_logs_list(
    limit: int = Query(default=60, ge=1, le=200),
    admin: dict = Depends(get_current_admin),
):
    """List immutable admin action and security audit log entries."""
    return {"logs": get_admin_audit_logs(limit=limit)}


@router.get("/performance")
async def admin_performance_dashboard(
    limit: int = Query(default=30, ge=5, le=100),
    admin: dict = Depends(get_current_admin),
):
    """Return real hardware acceleration status, live CPU/GPU/RAM usage, queue state & job timings."""
    from app.core.database import get_pipeline_metrics
    from app.services.rendering import capture_resource_snapshot, detect_hardware_profile
    from app.tasks.queue_manager import job_queue

    hw_profile = detect_hardware_profile()
    resources = capture_resource_snapshot(include_gpu=True)
    queue_snap = job_queue.get_queue_snapshot()
    runs = get_pipeline_metrics(limit=limit)

    completed = [r for r in runs if r.get("status") == "completed" and float(r.get("total_ms") or 0) > 0]
    n = len(completed)

    def _avg(field: str) -> float:
        if not n:
            return 0.0
        return round(sum(float(r.get(field) or 0.0) for r in completed) / n, 1)

    sub_5m_cnt = sum(
        1 for r in completed
        if float(r.get("first_clip_ready_ms") or r.get("total_ms") or 0.0) <= 300_000.0
    )

    summary = {
        "total_runs": len(runs),
        "completed_runs": n,
        "avg_queue_wait_ms": _avg("queue_wait_ms"),
        "avg_ingestion_ms": _avg("ingestion_ms"),
        "avg_audio_extract_ms": _avg("audio_extract_ms"),
        "avg_transcription_ms": _avg("transcription_ms"),
        "avg_analysis_ms": _avg("analysis_ms"),
        "avg_render_ms": _avg("render_ms"),
        "avg_upload_ms": _avg("upload_ms"),
        "avg_first_clip_ready_ms": _avg("first_clip_ready_ms"),
        "avg_total_ms": _avg("total_ms"),
        "sub_5min_rate_pct": round((sub_5m_cnt / n) * 100.0, 1) if n else 100.0,
    }

    return {
        "hardware": hw_profile,
        "resources": resources,
        "queue": queue_snap,
        "summary": summary,
        "runs": runs,
    }
