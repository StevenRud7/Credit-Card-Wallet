from app.workers import jobs
from app.workers.jobs import heartbeat, materialize_recurring_expenses
from app.workers.settings import WorkerSettings
from tests.conftest import make_settings


def test_cors_origins_parse_from_comma_string() -> None:
    settings = make_settings(cors_origins="http://a.test, http://b.test/ ,")
    assert settings.cors_origins == ["http://a.test", "http://b.test"]


def test_production_like() -> None:
    assert make_settings(app_env="staging").is_production_like
    assert not make_settings(app_env="development").is_production_like


async def test_heartbeat_is_idempotent_noop() -> None:
    assert await heartbeat({"job_try": 1}) == "ok"
    assert await heartbeat({"job_try": 2}) == "ok"


def test_worker_registers_scheduled_job() -> None:
    assert heartbeat in WorkerSettings.functions
    assert materialize_recurring_expenses in WorkerSettings.functions
    for name in (
        "signup_bonus_deadline_reminders",
        "credit_reset_reminders",
        "annual_fee_upcoming",
        "rotating_activation_reminders",
    ):
        assert getattr(jobs, name) in WorkerSettings.functions
    assert len(WorkerSettings.cron_jobs) == 6
