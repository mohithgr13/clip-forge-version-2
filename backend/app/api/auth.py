"""ClipForge AI - Auth & Activity Tracking API Routes (SQLite + bcrypt persisted)"""
import hashlib
import shutil
import time
import uuid
import re
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional
import bcrypt
from fastapi import APIRouter, HTTPException, Depends, Header, Request
from app.schemas.schemas import (
    UserAuth, UserProfile, UserProfileUpdate, PasswordChangeRequest
)
from app.core.config import settings
from app.core.database import (
    load_initial_state, upsert_user, save_session,
    delete_session, delete_user_record, record_credit_transaction,
    touch_user_activity, record_auth_event, record_admin_audit,
    _parse_admin_emails,
)

router = APIRouter()

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

# Load persisted state once cleanly at startup
_users_db, _sessions, _persisted_videos, _persisted_clips = load_initial_state()
_last_touch_mono: Dict[str, float] = {}
_last_heartbeat_mono: Dict[str, float] = {}


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash:
        return False
    if stored_hash.startswith("$2"):
        try:
            return bcrypt.checkpw(password.encode("utf-8"), stored_hash.encode("utf-8"))
        except Exception:
            return False
    # Legacy sha256 fallback for pre-migration rows
    return stored_hash == hashlib.sha256(password.encode("utf-8")).hexdigest()


def _client_meta(request: Optional[Request]) -> tuple[str, str]:
    if not request:
        return "", ""
    ip = (request.client.host if request.client else "") or ""
    ua = request.headers.get("user-agent", "") or ""
    return ip, ua


def _record_session_activity(user: dict, token: str, request: Optional[Request] = None, force_flush: bool = False) -> None:
    """Update user/session last_active_at in memory and throttled SQLite writes."""
    now_utc = datetime.now(timezone.utc)
    now_mono = time.monotonic()
    uid = user["id"]
    user["last_active_at"] = now_utc

    last_flush = _last_touch_mono.get(uid, 0.0)
    if force_flush or (now_mono - last_flush >= 30.0):
        _last_touch_mono[uid] = now_mono
        touch_user_activity(uid, token, now_utc)

    last_hb = _last_heartbeat_mono.get(uid, 0.0)
    if now_mono - last_hb >= 240.0:
        _last_heartbeat_mono[uid] = now_mono
        ip, ua = _client_meta(request)
        record_auth_event(uid, "heartbeat", ip_address=ip, user_agent=ua, session_token=token, created_at=now_utc)


def _resolve_active_session_user(
    request: Request,
    authorization: Optional[str],
    force_flush: bool = False,
) -> dict:
    """Validate Bearer session, reject suspended accounts, and record session activity."""
    if not authorization:
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.replace("Bearer ", "").strip()
    user = _sessions.get(token)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    if (user.get("status") or "active") != "active":
        raise HTTPException(status_code=403, detail="Account is suspended. Contact an administrator.")

    _record_session_activity(user, token, request=request, force_flush=force_flush)
    return user


def get_current_user(
    request: Request,
    authorization: Optional[str] = Header(None),
) -> dict:
    """Extract, verify, and track active session user from Bearer token."""
    return _resolve_active_session_user(request, authorization, force_flush=False)


def get_current_admin(
    request: Request,
    user: dict = Depends(get_current_user),
) -> dict:
    """Enforce admin authorization strictly on the backend."""
    if (user.get("role") or "user") != "admin":
        ip, _ = _client_meta(request)
        record_admin_audit(
            admin_user_id=user["id"],
            admin_email=user.get("email", ""),
            action="unauthorized_admin_attempt",
            details={"path": str(request.url.path), "method": request.method},
            ip_address=ip,
        )
        raise HTTPException(status_code=403, detail="Administrator privileges required")
    return user


@router.post("/signup")
async def signup(data: UserAuth, request: Request):
    """Register a new user with bcrypt-hashed password, initial credits, and activity tracking."""
    email = data.email.strip().lower()
    if not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address")
    if len(data.password or "") < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long")
    if email in _users_db:
        raise HTTPException(status_code=400, detail="Email already registered")

    admin_emails = _parse_admin_emails()
    has_existing_admin = any((u.get("role") or "user") == "admin" for u in _users_db.values())
    if admin_emails:
        assigned_role = "admin" if email in admin_emails else "user"
    else:
        # First registered account on a clean workspace bootstraps as admin owner; all others are user
        assigned_role = "admin" if (len(_users_db) == 0 and not has_existing_admin) else "user"

    now_utc = datetime.now(timezone.utc)
    user_id = str(uuid.uuid4())
    user = {
        "id": user_id,
        "email": email,
        "password_hash": _hash_password(data.password),
        "full_name": (data.full_name or "").strip(),
        "avatar_url": "",
        "plan": "free",
        "role": assigned_role,
        "status": "active",
        "credits": 10,
        "videos_processed": 0,
        "clips_generated": 0,
        "login_count": 1,
        "last_login_at": now_utc,
        "last_active_at": now_utc,
        "created_at": now_utc,
    }
    _users_db[email] = user
    upsert_user(user)
    record_credit_transaction(user_id, +10, 10, "Welcome starter credits")

    token = str(uuid.uuid4())
    _sessions[token] = user
    save_session(token, user_id, now_utc + timedelta(days=7))
    _last_touch_mono[user_id] = time.monotonic()
    _last_heartbeat_mono[user_id] = time.monotonic()

    ip, ua = _client_meta(request)
    record_auth_event(user_id, "register", ip_address=ip, user_agent=ua, session_token=token, created_at=now_utc)
    record_auth_event(user_id, "login", ip_address=ip, user_agent=ua, session_token=token, created_at=now_utc)

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserProfile(**user),
    }


@router.post("/login")
async def login(data: UserAuth, request: Request):
    """Log in an existing user and record login/session telemetry."""
    email = data.email.strip().lower()
    user = _users_db.get(email)
    if not user or not _verify_password(data.password, user.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    ip, ua = _client_meta(request)
    if (user.get("status") or "active") != "active":
        record_auth_event(user["id"], "login_blocked", ip_address=ip, user_agent=ua)
        raise HTTPException(status_code=403, detail="Account is suspended. Contact an administrator.")

    if not user["password_hash"].startswith("$2"):
        user["password_hash"] = _hash_password(data.password)

    if email in _parse_admin_emails():
        user["role"] = "admin"

    now_utc = datetime.now(timezone.utc)
    user["login_count"] = int(user.get("login_count") or 0) + 1
    user["last_login_at"] = now_utc
    user["last_active_at"] = now_utc
    upsert_user(user)

    token = str(uuid.uuid4())
    _sessions[token] = user
    save_session(token, user["id"], now_utc + timedelta(days=7))
    _last_touch_mono[user["id"]] = time.monotonic()
    _last_heartbeat_mono[user["id"]] = time.monotonic()

    record_auth_event(user["id"], "login", ip_address=ip, user_agent=ua, session_token=token, created_at=now_utc)

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserProfile(**user),
    }


@router.post("/ping")
async def activity_ping(
    request: Request,
    authorization: Optional[str] = Header(None),
):
    """Explicit client heartbeat keeping currently-active session timestamps accurate."""
    user = _resolve_active_session_user(request, authorization, force_flush=True)
    return {
        "status": "ok",
        "last_active_at": user["last_active_at"].isoformat(),
    }


@router.get("/me", response_model=UserProfile)
async def get_me(user: dict = Depends(get_current_user)):
    """Get current user profile."""
    return UserProfile(**user)


@router.put("/me", response_model=UserProfile)
async def update_me(
    data: UserProfileUpdate,
    user: dict = Depends(get_current_user),
):
    """Update current user profile."""
    if data.full_name is not None:
        user["full_name"] = data.full_name.strip()
    if data.avatar_url is not None:
        user["avatar_url"] = data.avatar_url.strip()
    upsert_user(user)
    return UserProfile(**user)


@router.put("/password")
async def change_password(
    data: PasswordChangeRequest,
    user: dict = Depends(get_current_user),
):
    """Update current user's password after verifying existing password."""
    if not _verify_password(data.current_password, user.get("password_hash", "")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if len(data.new_password or "") < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    user["password_hash"] = _hash_password(data.new_password)
    upsert_user(user)
    return {"message": "Password updated successfully"}


@router.delete("/me")
async def delete_me(user: dict = Depends(get_current_user)):
    """Permanently delete user account, sessions, projects, clips, and media files."""
    from app.api.videos import get_videos_db
    from app.api.clips import get_clips_db

    user_id = user["id"]
    videos_db = get_videos_db()
    clips_db = get_clips_db()

    user_project_ids = [pid for pid, v in videos_db.items() if v.get("user_id") == user_id]
    for pid in user_project_ids:
        shutil.rmtree(settings.upload_path / pid, ignore_errors=True)
        shutil.rmtree(settings.output_path / pid, ignore_errors=True)
        videos_db.pop(pid, None)

    for cid in [c_id for c_id, c in clips_db.items() if c.get("project_id") in user_project_ids or c.get("user_id") == user_id]:
        clips_db.pop(cid, None)

    for tok in [t for t, u in _sessions.items() if u.get("id") == user_id]:
        _sessions.pop(tok, None)

    _last_touch_mono.pop(user_id, None)
    _last_heartbeat_mono.pop(user_id, None)
    _users_db.pop(user["email"], None)
    delete_user_record(user_id)
    return {"message": "Account and associated media deleted permanently"}


@router.post("/logout")
async def logout(request: Request, authorization: Optional[str] = Header(None)):
    """Log out user, invalidate session token, and record logout telemetry."""
    if authorization:
        token = authorization.replace("Bearer ", "").strip()
        user = _sessions.pop(token, None)
        delete_session(token)
        if user:
            now_utc = datetime.now(timezone.utc)
            user["last_active_at"] = now_utc
            touch_user_activity(user["id"], None, now_utc)
            ip, ua = _client_meta(request)
            record_auth_event(
                user["id"], "logout", ip_address=ip, user_agent=ua, session_token=token, created_at=now_utc
            )
    return {"message": "Logged out"}


def get_initial_stores():
    return _persisted_videos, _persisted_clips


def get_users_db() -> Dict[str, dict]:
    return _users_db


def get_sessions_db() -> Dict[str, dict]:
    return _sessions
