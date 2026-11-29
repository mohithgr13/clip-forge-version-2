"""Test suite for ClipForge AI Backend Endpoints"""
import asyncio
from httpx import AsyncClient, ASGITransport
from app.main import app

async def run_tests():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        print("\n--- 1. Testing Health Endpoint ---")
        res = await client.get("/health")
        assert res.status_code == 200, f"Health failed: {res.text}"
        print("✓ /health passed:", res.json())

        print("\n--- 2. Testing Auth Signup ---")
        signup_payload = {"email": "creator@clipforge.ai", "password": "SecurePassword123!"}
        res = await client.post("/api/auth/signup", json=signup_payload)
        assert res.status_code == 200, f"Signup failed: {res.text}"
        data = res.json()
        token = data["access_token"]
        print("✓ /api/auth/signup passed, got token:", token[:12] + "...")

        headers = {"Authorization": f"Bearer {token}"}

        print("\n--- 3. Testing Auth Login ---")
        res = await client.post("/api/auth/login", json=signup_payload)
        assert res.status_code == 200, f"Login failed: {res.text}"
        print("✓ /api/auth/login passed")

        print("\n--- 4. Testing Auth /me ---")
        res = await client.get("/api/auth/me", headers=headers)
        assert res.status_code == 200, f"Auth me failed: {res.text}"
        user_info = res.json()
        print("✓ /api/auth/me passed, email:", user_info["email"], "credits:", user_info["credits"])

        print("\n--- 5. Testing Plans Endpoints ---")
        res1 = await client.get("/api/users/plans")
        res2 = await client.get("/api/plans")
        assert res1.status_code == 200 and res2.status_code == 200
        print("✓ /api/users/plans and /api/plans passed. Plans available:", list(res1.json().keys()))

        print("\n--- 6. Testing Dashboard Stats ---")
        res = await client.get("/api/projects/dashboard", headers=headers)
        assert res.status_code == 200, f"Dashboard failed: {res.text}"
        dash = res.json()
        print("✓ /api/projects/dashboard passed:", dash)

        print("\n--- 7. Testing YouTube Ingestion ---")
        yt_payload = {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}
        res = await client.post("/api/videos/youtube", json=yt_payload, headers=headers)
        assert res.status_code == 200, f"YouTube ingestion failed: {res.text}"
        project_data = res.json()
        proj_id = project_data["project_id"]
        print("✓ /api/videos/youtube passed, project_id:", proj_id)

        print("\n--- 8. Testing Project Status ---")
        res = await client.get(f"/api/videos/{proj_id}/status", headers=headers)
        assert res.status_code == 200, f"Video status failed: {res.text}"
        print("✓ /api/videos/{id}/status passed:", res.json())

        print("\n--- 9. Testing Project List ---")
        res = await client.get("/api/projects/", headers=headers)
        assert res.status_code == 200, f"List projects failed: {res.text}"
        projects_list = res.json()
        print("✓ /api/projects/ passed, total projects:", projects_list["total"])

        print("\n--- 10. Testing Clips Project Route ---")
        res = await client.get(f"/api/clips/project/{proj_id}", headers=headers)
        assert res.status_code == 200, f"List clips failed: {res.text}"
        print("✓ /api/clips/project/{id} passed")

    print("\n==========================================")
    print(" ALL BACKEND API TESTS PASSED SUCCESSFULLY! ")
    print("==========================================\n")

if __name__ == "__main__":
    asyncio.run(run_tests())
