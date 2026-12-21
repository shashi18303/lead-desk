# Lead Desk – Incident Report

## 1. Late-night leads missing from daily summary

**Cause:** The digest calculated date boundaries using the server's local timezone instead of Indian Standard Time (IST).

**Fix:** Updated the digest window to use explicit IST boundaries and UTC timestamps when querying the database.

**Regression test:** `digest window uses IST midnight regardless of server timezone`.

## 2. Dashboard lead count resetting in production

**Cause:** The dashboard count was stored in application memory. Different server instances did not share that memory.

**Fix:** Replaced the in-memory counter with a database query that counts leads created during the current IST day.

**Regression test:** `dashboard count is shared across multiple API instances`.

## 3. Slow leads list

**Cause:** The API performed additional database queries for each lead to retrieve owner names and note counts.

**Fix:** Optimized the query using a SQL JOIN and a notes-count subquery.

**Regression test:** `leads list uses a fixed number of database queries`.

## 4. Managers seeing leads from other teams

**Cause:** The access-control logic allowed managers to view leads belonging to every team.

**Fix:** Restricted managers to their own team's leads. Also applied the same access scope to individual lead details and note creation.

**Regression test:** `manager can only see leads from their own team`.

## 5. Existing notes appearing empty after migration

**Cause:** Migration 003 used an incorrect NULL condition when copying existing note content.

**Fix:** Added migration 004 to copy the old `body` value into `content` wherever the new column is NULL.

**Regression test:** `existing notes are copied into the content column by migration 004`.

## 6. Duplicate enquiries creating multiple leads and emails

**Cause:** Repeated form submissions were inserted as new leads, and the thank-you email was sent for every request.

**Fix:** Added a unique partial index on `submission_id` and used an insert operation that ignores duplicate submission IDs. The API returns the existing lead for duplicate requests and sends the thank-you email only for a newly inserted lead.

**Regression test:** `duplicate enquiry submissions create only one lead and one email`.

## Test results

Command: `npm test`

- Total tests: 10
- Passed: 10
- Failed: 0

All six reported issues have regression tests covering the fixes.