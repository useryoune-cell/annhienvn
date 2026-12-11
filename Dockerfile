FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
COPY requirements.txt ./
RUN pip install -r requirements.txt
COPY server.py ./
COPY backend ./backend
COPY public ./public
COPY seed ./seed
ENV APP_ENV=production PORT=3218 DATA_DIR=/app/data
RUN groupadd --system app && useradd --system --gid app app \
    && mkdir -p /app/data && chown -R app:app /app
USER app
EXPOSE 3218
CMD ["python", "server.py"]
