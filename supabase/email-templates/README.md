# Pluto email templates

Supabase sends auth emails. Paste each file into **Supabase, Authentication, Email Templates** and set the subject:

- `recovery.html`: subject "Pluto password reset code"
- `confirmation.html`: subject "Confirm your Pluto account"
- `invite.html`: subject "You have been invited to Pluto"
- `email-change.html`: subject "Confirm your new Pluto email"

The **recovery** template must show `{{ .Token }}`: the admin "Forgot password" screen asks for that code.

## Sending to real inboxes (required for production)
Supabase's built-in mailer is for testing only (tiny hourly limit, team members only). Set custom SMTP under
**Authentication, Emails, SMTP Settings** with a provider such as Resend, Brevo or Amazon SES, using a sender on your own domain
(add the SPF and DKIM records the provider gives you). Also set **Authentication, URL Configuration**: Site URL = your Vercel domain.

Employees have no real email, so they cannot use "Forgot password"; their admin resets it on the Employees page.
