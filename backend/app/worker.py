"""Celery entrypoint (only used when USE_CELERY=1):  celery -A app.worker.celery_app worker -l info"""
from celery import Celery

from .config import REDIS_URL
from .db import init_db
from .pipeline import run_job

celery_app = Celery("clipmind", broker=REDIS_URL, backend=REDIS_URL)
celery_app.conf.task_acks_late = True
init_db()


@celery_app.task(name="clipmind.run_job")
def run_job_task(job_id: str) -> None:
    run_job(job_id)
