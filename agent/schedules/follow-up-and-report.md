---
cron: "0 * * * *"
---

Check user-configured outreach schedules first by calling `get_due_schedules`:

1. **If `dueSchedules` is NOT empty:**
   - First call `check_gmail_replies` to read any recent Gmail replies from contacted businesses, record them with `record_vendor_reply`, and reply politely via `send_vendor_outreach` if needed.
   - For each schedule in `dueSchedules`:
     - Call `get_negotiation_report` so you never duplicate outreach.
     - Call `search_businesses` for `schedule.city` and `schedule.category`, and contact up to `schedule.maxBusinesses` new businesses using `find_business_contacts` and `send_vendor_outreach` (signed as **eve**, no-price website preview pitch).
   - Call `notify_user` with a clear summary report of the scheduled run.

2. **If `dueSchedules` IS empty:**
   - Briefly call `check_gmail_replies`. Only call `notify_user` if a new vendor reply was found.
