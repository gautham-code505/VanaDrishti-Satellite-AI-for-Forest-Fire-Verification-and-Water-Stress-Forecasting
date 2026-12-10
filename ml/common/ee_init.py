"""Start Earth Engine with clear messages instead of long tracebacks for the usual setup mistakes."""

from __future__ import annotations

import re

REGISTER_URL = "https://code.earthengine.google.com/register"
# Google Cloud project ids: lowercase letters, digits, hyphens, starting with a letter. Classic ids are
# 6–30 chars; newer auto-created ones look like project-<uuid>, so allow up to 63 to never block a real id.
PROJECT_RE = re.compile(r"^[a-z][a-z0-9-]{4,61}[a-z0-9]$")
PLACEHOLDER_HINTS = ("your", "gcp_project", "<", ">", "project-id", "project_id")


class SetupError(SystemExit):
    """Exit with a readable message (no traceback)."""

    def __init__(self, message: str):
        super().__init__(f"\nSETUP PROBLEM: {message}\n")


def clean_project_id(project: str | None) -> str:
    """Strip spaces/quotes and reject placeholders or impossible ids before calling Earth Engine."""
    if project is None or not project.strip().strip("'\""):
        raise SetupError(
            "no Google Cloud project given. Pass --project <your-project-id> (or set EE_PROJECT).\n"
            f"No project yet? Register one for non-commercial Earth Engine use: {REGISTER_URL}"
        )
    pid = project.strip().strip("'\"").strip()
    if any(h in pid.lower() for h in PLACEHOLDER_HINTS):
        raise SetupError(
            f"'{pid}' is the placeholder from the instructions, not a real project id.\n"
            f"Use your own id, e.g. vanadrishti-123456 (find it at {REGISTER_URL} or console.cloud.google.com)."
        )
    if not PROJECT_RE.match(pid):
        raise SetupError(
            f"'{pid}' is not a valid Google Cloud project id: use lowercase letters, digits or hyphens, "
            "starting with a letter: the project ID, not the display name such as 'My First Project'."
        )
    return pid


def service_account_credentials(ee):
    """Credentials from EE_SERVICE_ACCOUNT_KEY (the JSON key file's text, e.g. a GitHub secret), else None.

    Used by unattended jobs (GitHub Actions). On a laptop, leave it unset and use `earthengine authenticate`.
    The key text is never printed.
    """
    import json
    import os

    raw = os.environ.get("EE_SERVICE_ACCOUNT_KEY", "").strip()
    if not raw:
        if os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
            # Keyless sign-in: GitHub Actions' google-github-actions/auth (Workload Identity Federation) writes a
            # short-lived credential file and sets this variable. No key exists anywhere.
            import google.auth

            creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/earthengine",
                                                   "https://www.googleapis.com/auth/cloud-platform"])
            return creds
        return None
    try:
        email = json.loads(raw)["client_email"]
    except (ValueError, KeyError):
        raise SetupError("EE_SERVICE_ACCOUNT_KEY is set but is not a service account JSON key.") from None
    return ee.ServiceAccountCredentials(email, key_data=raw)


def init_ee(project: str | None):
    """Initialise Earth Engine for `project` and return the ee module."""
    pid = clean_project_id(project)
    import ee

    try:
        creds = service_account_credentials(ee)
        ee.Initialize(creds, project=pid) if creds is not None else ee.Initialize(project=pid)
    except Exception as err:  # translate the common failures into one actionable line
        text = str(err)
        low = text.lower()
        if "not found or deleted" in low or "project" in low and "not found" in low:
            raise SetupError(f"Google Cloud project '{pid}' does not exist or you have no access. Check the id at {REGISTER_URL}.") from None
        if "not registered" in low or "earth engine api has not been used" in low or "not been enabled" in low:
            raise SetupError(f"project '{pid}' is not registered for Earth Engine yet. Register it at {REGISTER_URL}.") from None
        if "credentials" in low or "authenticate" in low or "auth" in low and "token" in low:
            raise SetupError("Earth Engine sign-in missing or expired. Run:  earthengine authenticate") from None
        if "permission" in low or "403" in low:
            raise SetupError(f"your Google account has no permission on project '{pid}'. Ask the project owner to add you.") from None
        raise
    return ee
