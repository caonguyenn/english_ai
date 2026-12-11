"""The worker must register every task the API enqueues (it silently discards unknown ones)."""


def test_summarize_task_registered_on_worker_app():
    from app.tasks.celery_app import celery_app

    celery_app.loader.import_default_modules()  # what the worker does at startup
    assert "app.tasks.summarize.summarize_session" in celery_app.tasks
