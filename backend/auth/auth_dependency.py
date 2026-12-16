import os
import jwt
from fastapi import Header, HTTPException
from dotenv import load_dotenv

load_dotenv()

_SECRET = os.environ["BACKEND_JWT_SECRET"]
if len(_SECRET.encode("utf-8")) < 32:
    raise RuntimeError("BACKEND_JWT_SECRET must be at least 32 bytes")
_ISSUER = "lumen-frontend"
_AUDIENCE = "lumen-backend"


async def get_verified_user_id(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or malformed Authorization header")
    token = authorization.removeprefix("Bearer ").strip()
    try:
        payload = jwt.decode(
            token,
            _SECRET,
            algorithms=["HS256"],
            audience=_AUDIENCE,
            issuer=_ISSUER,
            options={"require": ["exp", "sub", "iss", "aud"]},
            leeway=60,
        )
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")
    return payload["sub"]
