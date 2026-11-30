from __future__ import annotations

import smtplib
from email.message import EmailMessage

from config import settings


def _send_email(recipient: str, subject: str, text: str, html: str) -> None:
    if not settings.SMTP_HOST or not settings.MAIL_FROM:
        raise RuntimeError("SMTP is not configured")

    message = EmailMessage()
    message["From"] = settings.MAIL_FROM
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(text)
    message.add_alternative(html, subtype="html")

    smtp_class = smtplib.SMTP_SSL if settings.SMTP_PORT == 465 else smtplib.SMTP
    with smtp_class(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as smtp:
        if settings.SMTP_PORT != 465 and settings.SMTP_USE_TLS:
            smtp.starttls()
        if settings.SMTP_USERNAME:
            smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
        smtp.send_message(message)


def send_password_reset_email(recipient: str, reset_url: str) -> None:
    text = (
        "你正在重置 LearningMaster 密码。\n"
        f"请在 30 分钟内打开链接：{reset_url}\n"
        "如果这不是你的操作，请忽略此邮件。链接只能使用一次。"
    )
    html = (
        "<html><body style=\"font-family:Arial,sans-serif;color:#202020;line-height:1.7\">"
        "<h2>重置 LearningMaster 密码</h2>"
        "<p>请在 30 分钟内点击下方按钮。链接只能使用一次。</p>"
        f"<p><a href=\"{reset_url}\" style=\"display:inline-block;padding:12px 20px;background:#202020;color:#fff;text-decoration:none;border-radius:6px\">重置密码</a></p>"
        "<p>如果这不是你的操作，请忽略此邮件。</p>"
        "</body></html>"
    )
    _send_email(recipient, "LearningMaster 密码找回", text, html)


def send_password_changed_email(recipient: str) -> None:
    text = "你的 LearningMaster 密码已更新。如果这不是你的操作，请立即重新找回密码并检查账户。"
    html = (
        "<html><body style=\"font-family:Arial,sans-serif;color:#202020;line-height:1.7\">"
        "<h2>密码已更新</h2>"
        "<p>你的 LearningMaster 密码已更新。如果这不是你的操作，请立即重新找回密码并检查账户。</p>"
        "</body></html>"
    )
    _send_email(recipient, "LearningMaster 密码已更新", text, html)
