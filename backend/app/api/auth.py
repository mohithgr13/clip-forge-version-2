"""ClipForge AI - Auth API Routes"""
from fastapi import APIRouter, HTTPException, Depends, Header
from typing import Optional
from app.schemas.schemas import UserAuth, UserProfile, UserProfileUpdate
from app.core.config import settings

router = APIRouter()

# In-memory user store for local development (replaced by Supabase in production)
_users_db: dict = {}
_sessions: dict = {}


def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    """Extract and verify user from auth header."""
    if not authorization:
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.replace("Bearer ", "")
    user = _sessions.get(token)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return user


@router.post("/signup")
async def signup(data: UserAuth):
    """Register a new user."""
    if data.email in _users_db:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    import uuid
    import hashlib
    user_id = str(uuid.uuid4())
    password_hash = hashlib.sha256(data.password.encode()).hexdigest()
    
    user = {
        "id": user_id,
        "email": data.email,
        "password_hash": password_hash,
        "full_name": data.full_name or "",
        "avatar_url": "",
        "plan": "free",
        "credits": 10,
        "videos_processed": 0,
        "clips_generated": 0,
    }
    _users_db[data.email] = user
    
    token = str(uuid.uuid4())
    _sessions[token] = user
    
    return {
        "access_token": token,
        "user": UserProfile(**user),
    }


@router.post("/login")
async def login(data: UserAuth):
    """Log in an existing user."""
    import hashlib
    import uuid
    
    user = _users_db.get(data.email)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    password_hash = hashlib.sha256(data.password.encode()).hexdigest()
    if user["password_hash"] != password_hash:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    token = str(uuid.uuid4())
    _sessions[token] = user
    
    return {
        "access_token": token,
        "user": UserProfile(**user),
    }


@router.get("/me", response_model=UserProfile)
async def get_me(user: dict = Depends(get_current_user)):
    """Get current user profile."""
    return UserProfile(**user)


@router.put("/me", response_model=UserProfile)
async def update_me(
    data: UserProfileUpdate,
    user: dict = Depends(get_current_user)
):
    """Update current user profile."""
    if data.full_name is not None:
        user["full_name"] = data.full_name
    if data.avatar_url is not None:
        user["avatar_url"] = data.avatar_url
    return UserProfile(**user)


@router.post("/logout")
async def logout(authorization: Optional[str] = Header(None)):
    """Log out user."""
    if authorization:
        token = authorization.replace("Bearer ", "")
        _sessions.pop(token, None)
    return {"message": "Logged out"}
