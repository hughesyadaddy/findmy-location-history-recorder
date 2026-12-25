# Stale-only Find My refresh service (and, with a different command, the fix-interval logger).
# Standard library only, so the plain Python image is enough.
FROM python:3.12-alpine
WORKDIR /app
COPY stale_refresh.py /app/stale_refresh.py
ENV PYTHONUNBUFFERED=1 TZ=America/New_York
CMD ["python", "/app/stale_refresh.py"]
