from concurrent.futures import ThreadPoolExecutor

from .config import USE_CELERY
from .pipeline import run_job

_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="clipmind")


def submit(job_id: str) -> None:
    if USE_CELERY:
        from .worker import run_job_task

        run_job_task.delay(job_id)
    else:
        _pool.submit(run_job, job_id)
