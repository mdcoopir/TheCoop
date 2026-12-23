# Vacation Marketplace (TheCoop) — UI QA Testing Guide

> **Audience:** Contract / QA Engineers testing the Vacation Marketplace web application UI.
> **Goal:** Verify all Guest, Host, Plus Member, and Admin workflows end-to-end across desktop and mobile browsers before production release.

> [!CAUTION]
> **NEVER use real credit cards, real bank accounts, or real Social Security Numbers.** Only use the official Stripe Test Mode credentials and test data in Section 2 below.

---

## 1. Test Environment & Access (Fill In Before Sharing)

Fill in the staging details below before handing this guide to your QA tester(s):

| Item | Value |
| :--- | :--- |
| **App URL (Staging / Test)** | `https://coop-web-1030984608933.us-west4.run.app/` |
| **API Base URL** | `https://coop-api-1030984608933.us-west4.run.app/api` |
| **Admin Test Account** | Email: `mdcoopir@gmail.com` · Password: `noneOfYourBusiness1!` |
| **Host Plus Test Account** | Email: `Same` · Password: `noneOfYourBusiness1!` |
| **Free Host Test Account** | Email: `testuser1@cooperonlinesolutions.com ` · Password: `noneOfYourBusiness1` |
| **Guest Plus Test Account** | Email: `testuser1@cooperonlinesolutions.com` · Password: `noneOfYourBusiness1` |
| **Free Guest Test Account** | Email: `mdcoopir@gmail.com` · Password: `noneOfYourBusiness` |
| **Firebase Test Phone #1 + OTP** | Phone: `+1 555-010-0001` · Code: `123456` |
| **Firebase Test Phone #2 + OTP** | Phone: `+1 555-010-0002` · Code: `123456` |
| **Firebase Test Phone #2 + OTP** | Phone: `+1 555-010-0003` · Code: `123456` |
| **Firebase Test Phone #2 + OTP** | Phone: `+1 555-010-0004` · Code: `123456` |
| **Bug Tracker / Slack Channel** | `https://github.com/mdcoopir-cos/VacationMarketPlace-QA/issues` |


> [!TIP]
> **Tip for the Hiring Manager (SMS Verification):** Vacation Marketplace requires US (`+1`) SMS OTP via Firebase Phone Auth before a user can book, list a property, or buy ads. To let hired testers verify new accounts without needing US SIM cards, add 2–5 **Test Phone Numbers** in **Firebase Console → Authentication → Sign-in method → Phone → Phone numbers for testing** (e.g., `+1 650-555-0101` with OTP `123456`) and paste them into the table above.

### Required Browser & Viewport Coverage
Test core flows across at least:
- **Desktop:** Latest Chrome (primary), plus spot-checks on Firefox / Safari / Edge (`1440×900` and `1280×720`)
- **Mobile:** Responsive viewport or real device (`390×844` iPhone / Android portrait) — verify horizontal scrolling on tab bars, modal sizing, and checkout usability.
- **DevTools Open:** Keep Chrome DevTools **Console** and **Network** tabs open during testing. Any uncaught JS error or unexpected `500` API response should be logged as a bug.

---

## 2. Fake Payment Credentials & Copy-Paste Test Data

### A. Stripe Test Credit Cards (Bookings, Subscriptions, Listing Boosts & Self-Serve Ads)
For **every** card below, use:
- **Expiration Date:** Any valid future date (e.g., `12/34`)
- **CVC / Security Code:** Any 3 digits (e.g., `123`), or any 4 digits for Amex (e.g., `1234`)
- **ZIP / Postal Code:** Any 5-digit US ZIP (e.g., `86336`)
- **Cardholder Name:** `QA Tester`

| Test Scenario | Card Number | Expected Outcome |
| :--- | :--- | :--- |
| **Visa — Standard Success** | `4242 4242 4242 4242` | Payment succeeds immediately |
| **Mastercard — Standard Success** | `5555 5555 5555 4444` | Payment succeeds immediately |
| **Amex — Standard Success** | `3782 8224 6310 005` | Payment succeeds immediately (4-digit CVC) |
| **3D Secure (3DS2) Auth Required** | `4000 0027 6000 3184` | Opens Stripe 3DS test modal — test both **Complete** and **Fail** |
| **Generic Card Decline** | `4000 0000 0000 0002` | Payment declined — error shown, booking **NOT** confirmed |
| **Insufficient Funds** | `4000 0000 0000 9995` | Declined with insufficient funds error |
| **Expired Card** | `4000 0000 0000 0069` | Declined with expired card error |
| **Incorrect CVC** | `4000 0000 0000 0127` | Declined with CVC validation error |
| **Lost / Stolen Card (Fraud)** | `4000 0000 0000 0341` | Declined — booking **NOT** confirmed |

---

### B. Stripe Connect Express Test Data (Host Payout Onboarding)
Hosts must complete Stripe Connect onboarding on `/dashboard` before publishing a listing from `DRAFT` to `ACTIVE`. On the hosted Stripe Connect Express test screens, enter:

| Field on Stripe Connect Screen | Test Value |
| :--- | :--- |
| **Mobile Phone Number** | `000-000-0000` *(or click "Use test phone number")* |
| **Stripe SMS Verification Code** | `000000` *(or click "Use test code")* |
| **Business Type** | Individual / Sole Proprietor |
| **Date of Birth** | `01/01/1901` *(guaranteed instant verification)* |
| **Social Security Number (Last 4)** | `0000` *(Full SSN if asked: `000-00-0000`)* |
| **Address** | `123 Main St, Sedona, AZ 86336` |
| **Bank Routing Number** | `110000000` |
| **Bank Account Number (Success)** | `000123456789` |
| **Bank Account Number (Payout Failure)** | `000111111116` *(optional negative test)* |
| **ID Document Upload (if prompted)** | Click **"Use test document"** on Stripe's test screen |

---

### C. Copy-Paste Sample Property Data (for Creating Test Listings)

- **Sample Property A (Sedona, AZ):**
  - **ZIP:** `86336` · **Street:** `123 Canyon View Rd` · **City:** `Sedona` · **State:** `AZ` · **Country:** `US`
  - **Headline:** `Red Rock Modern Desert Retreat with Private Hot Tub`
  - **Description:** `Enjoy panoramic red rock views from this newly updated 2-bedroom Sedona retreat. Includes a private hot tub, full chef's kitchen, fast Wi-Fi, EV charger, and easy access to Oak Creek trails.`
  - **Base Rate:** `245` · **Cleaning Fee:** `125` · **Security Deposit:** `300`
- **Sample Property B (Kissimmee, FL):**
  - **ZIP:** `34747` · **Street:** `2546 Renshaw St` · **City:** `Kissimmee` · **State:** `FL` · **Country:** `US`
  - **Headline:** `Disney-Area Resort Condo with Private Pool & Water Park`
  - **Description:** `Family-friendly 2-bedroom vacation condo minutes from Orlando theme parks. Features a private heated plunge pool, complimentary resort water park access, themed kids bedroom, and free parking.`
  - **Base Rate:** `180` · **Cleaning Fee:** `110` · **Security Deposit:** `250`
- **Sample Photos:** Use any 2–4 clean `.jpg` / `.png` / `.webp` house images (under 5 MB each).

---

## 3. End-to-End Test Suites

Mark each test **PASS / FAIL / BLOCKED** and file a bug report (Section 4) for any failure.

### Suite 1: Authentication & Verification (`/register`, `/login`, `/account/verify`)
- [ ] **1.1 New Account Sign-Up (`/register`):** Create a new account with email & password. Verify password policy enforcement (12–128 characters, uppercase, lowercase, number, and special character — live strength checklist updates as you type) and invalid email inline errors.
- [ ] **1.2 Sign-In & Password Reset (`/login`):** Log out and sign back in with email/password. Test wrong password error message. Test **"Forgot password"** flow and Google Sign-In popup (if enabled).
- [ ] **1.3 Verification Gate Enforcement:** Before verifying email & phone, try visiting `/properties/new`, `/dashboard/ads`, or booking on `/properties/[id]`. Confirm a clear warning banner blocks the action and links to `/account/verify`.
- [ ] **1.4 Profile & ID Verification (`/account/verify`):**
  - Fill out profile details, test birth date validation (under 18 must be rejected).
  - Test **Email Verification** button.
  - Test **SMS Phone Verification** using a US `+1` Firebase test number + 6-digit OTP code from Section 1. Test an invalid 6-digit code first to verify error handling, then enter the valid code.
  - Select **Vacation Experiences** preferences and save.
  - Test **Password & Security** card: change password (verify mismatch/short-password errors, then valid current + new password update) and test the **"Forgot current password? Email reset link"** shortcut (or Google-only setup email flow).
  - Confirm verified badges update and gated pages unlock.

---

### Suite 2: Home, Search, Filters & Global AI Assistant (`/`, `/search`)
- [ ] **2.1 Home Page Hero Search (`/`):** Enter a destination city, check-in/check-out dates, and guest count → click Search. Confirm redirect to `/search?...` with filters pre-filled.
- [ ] **2.2 Location & Radius Search (`/search`):** Search by City/State (e.g., `Sedona, AZ`), 5-digit ZIP (`86336`), and exact street address. Verify results load and distance sorting works.
- [ ] **2.3 Filters & Sorting:** Combine Vacation Experience carousel pills, Check-In/Out dates, Guest count, Max Price, and Amenity toggles (`Fast Wi-Fi`, `Pool`, `Hot Tub`, `Pet Friendly`, etc.). Test every Sort dropdown option (`Recommended`, `Distance`, `Price: Low to High`, `Price: High to Low`, `Most Guests`, `Most Bedrooms`). Click **Reset** and confirm all filters clear.
- [ ] **2.4 Featured Properties & External Previews:** Verify featured listings display their Featured highlight at the top of search results. If external Airbnb/Vrbo preview results appear, click one to verify the preview modal opens cleanly.
- [ ] **2.5 Ad Slots & Ad-Free Check:** As a Free user, verify sponsored/ad banners render cleanly without overlapping content. As an **Ad-Free** subscriber, verify ad banners are hidden across Home, Search, and Property Detail pages.
- [ ] **2.6 Global AI Chat Drawer:** Open the floating AI Chat widget (bottom-right), ask a question about platform policies (e.g., *"How do security deposits and cancellations work?"*), and confirm a relevant answer streams/returns cleanly.

---

### Suite 3: Memberships & Subscriptions (`/account/subscription`)
- [ ] **3.1 Plans & Billing Interval Toggle:** Toggle between **Annual** and **Monthly** billing. Verify prices update accurately for **Guest Plus**, **Host Plus**, and standalone **Ad-Free Browsing**.
- [ ] **3.2 Subscribe Checkout (Success):** Subscribe to **Host Plus** (or **Guest Plus**) using Visa `4242 4242 4242 4242`. Confirm redirect back with `?status=success`, green welcome banner, and active membership status immediately reflected in the UI.
- [ ] **3.3 Subscribe Checkout (Cancelled):** Start checkout for another plan, click Back / Cancel on Stripe Checkout, and confirm clean return with no error crash and plan unchanged.
- [ ] **3.4 Stripe Billing Portal:** Click **Manage Subscription** and verify Stripe Customer Portal opens cleanly.

---

### Suite 4: List Your Property — 5 Tabs, Indicators & AI Wizards (`/properties/new`)
Test this suite once as a **Free Host** (to verify Host Plus gating) and once as a **Host Plus** member.

- [ ] **4.1 Tab Bar & Live Missing-Info Indicators:**
  - Verify all 5 tabs appear: **1. Location & Details**, **2. Space & Amenities**, **3. Pricing & Fees**, **4. Policies & Sync**, **5. Photos**.
  - Confirm tabs missing required info show an **amber badge with the missing count**, hover tooltip listing missing fields, and the **"Needs info on this tab:"** helper strip right under the tabs.
  - As you fill in each required field on Tab 1, confirm items disappear from the strip in real time and the tab flips to a **green checkmark (`✓`)** when complete.
  - Verify Tab 5 (**Photos**) shows **Optional** when empty and updates to a green checkmark + photo count once images are added.
  - Verify **Previous / Next** buttons step through tabs and update `?tab=...` in the URL; verify switching tabs does **not** wipe out typed values or rich-text content.
- [ ] **4.2 Cross-Tab Validation on Submit:** Leave a required field empty on Tab 1 (e.g., Headline), switch to Tab 5, and click **Save Property Draft**. Confirm the page automatically jumps back to Tab 1 and shows a clear error banner.
- [ ] **4.3 Tab 1 — Location, AI Copy & Listing Importer:**
  - Type ZIP `86336` first, then start typing Street Address → verify autocomplete / **Derive City & State** populates City, State, Latitude, and Longitude.
  - Click **Generate Headlines & Descriptions**:
    - *Free Host:* Confirm Host Plus upgrade message appears.
    - *Host Plus:* Confirm headlines, descriptions, and any detected Capacity & Amenities return; test clicking a headline, selecting a description, and clicking **Apply Capacity & Amenities** (check Tab 2 updated!).
  - Test **Import from Airbnb / Vrbo / Zillow** card with a valid listing URL (optional) or invalid URL (verify clean error message).
- [ ] **4.4 Tab 2 — Space & Amenities:** Adjust Bedrooms/Bathrooms, add/edit/remove beds in **Bed Configurations** and confirm **Total Beds (Auto)** and **Max Guests (Auto)** recalculate live. Toggle Amenities and select up to 7 Vacation Experiences (verify an 8th cannot be selected).
- [ ] **4.5 Tab 3 — Get AI Price (Track Changes):**
  - Click **Get AI Price** next to Base Nightly Rate:
    - *Free Host:* Must be clickable and show `"To use this feature, you have to be a Host Plus member."` with an upgrade link.
    - *Host Plus:* Confirm Track Changes UI (`~~old~~ → new`) appears on **all 3 fields**: **Base Nightly Rate**, **Cleaning Fee**, and **Security Deposit**.
    - Test individual **Accept** (`✓`) and **Decline** (`✕`) buttons, as well as **Accept All** / **Decline All** and Conservative / Market / Premium positioning pills.
- [ ] **4.6 Tab 3 — "Guide Me" Interactive Pricing Wizard:**
  - Click **Guide Me** in the Nightly Rate & Fees header.
  - Step through Base Rate, Cleaning Fee, Security Deposit, Pricing Strategy, Min Stay, Max Stay.
  - Verify every field shows all 5 blocks: **What It Is**, **How It's Used**, **AI Recommended Value**, **Why AI Recommends This**, and **When to Use Another Value**.
  - Click **More details** / **Less details** toggles on each card.
  - Click **Use AI Value** and verify the underlying form field updates immediately.
  - Select **AI Smart Pricing Agent** (as Host Plus) and advance to **Optional: Advanced AI Customizations**:
    - Test **Customize Advanced AI Settings** → confirm all 8 advanced steps show `Optional` badge, **Skip Optional**, and **Finish Early**.
    - Test **Skip Optional Advanced Settings** → confirm it jumps straight to the final summary.
  - Test **Finish Later** mid-wizard → verify the button changes to **Resume Guide** with the saved step badge, refresh the page, click **Resume Guide**, and confirm it picks up at the exact saved step with entered values preserved (and clears once completed via **Done — Return to Form**).
  - Close wizard via **Done — Return to Form** and verify all values synced.
- [ ] **4.7 Tab 3 — Pricing Strategy Safety Rules:** Select **AI Smart Pricing Agent** and clear the **Minimum Acceptable Price Floor** input. Confirm Tab 3 immediately shows an amber `1` indicator (`AI Minimum Price Floor`) and blocks submission until filled.
- [ ] **4.8 Tab 4 & Tab 5 — Policies, Sync, Photos & Save Draft:** Choose a Cancellation Policy, optionally enter a test `.ics` URL, upload 2–3 photos on Tab 5 (confirm first photo is marked Cover), and click **Save Property Draft**. Confirm redirect to `/dashboard` with the new listing saved in `DRAFT` status.
- [ ] **4.9 Edit Property (`/properties/edit/[id]`):** Open the newly created property for editing, update the headline and cleaning fee, save, refresh, and verify changes persisted.

---

### Suite 5: Host Dashboard — All 5 Tabs (`/dashboard`)
- [ ] **5.1 Tab Navigation:** Switch across **Overview & Listings**, **Calendar**, **Earnings & Taxes**, **Inbox & Auto-Messages**, and **Ad Manager**. Confirm URL updates (`/dashboard`, `/dashboard/calendar`, `/dashboard/financials`, `/dashboard?tab=messages`, `/dashboard/ads`) and browser refresh keeps the active tab.
- [ ] **5.1b Host Property Calendar (`/dashboard/calendar`):** Select a property, verify color-coded VMP bookings (with guest details on click), Airbnb/Vrbo synced blocks, Owner Stays, Maintenance blocks, and nightly prices. Click open dates to **Block Dates** and **Set Custom Nightly Rate**, then test one-click **Unblock These Dates** and removing a custom date rate.
- [ ] **5.2 Stripe Connect Payout Onboarding:** Click **Connect Stripe Payouts**, complete the Express onboarding flow using the Stripe Connect test data in Section 2B (`000-000-0000`, OTP `000000`, DOB `01/01/1901`, SSN `0000`, Routing `110000000`, Account `000123456789`). Confirm status updates to Connected / Payouts Enabled.
- [ ] **5.3 Listing Lifecycle:**
  - Switch your test property from **DRAFT → ACTIVE**.
  - Test **Pause** and **Reactivate**.
  - Test **Manual Date Block** (block 3 future dates for Owner Block / Maintenance) and confirm those dates appear blocked on `/properties/[id]`.
  - Test **Inline Pricing Strategy** panel and **Default Pricing Strategy** card.
  - Test **Boost / Featured Property** Stripe checkout with Visa `4242...` → confirm Featured badge activates.
  - Test **Remove / Archive** (confirm warning about 3-year archive retention) and **Restore** from Archived section.
- [ ] **5.4 Earnings & Taxes (`/dashboard/financials`):** Verify revenue metrics, RevPAR/occupancy stats, tax rules editor, and export/download controls render without errors.
- [ ] **5.5 Inbox & Auto-Messages (`/dashboard?tab=messages`):** View guest message threads, send a reply, and configure/save an automated guest message template.
- [ ] **5.6 Self-Serve Ad Manager (`/dashboard/ads`):** Create a paid banner campaign (select placement e.g. `SEARCH_TOP`, upload banner image, enter title & target URL, pay with Visa `4242...`). Confirm campaign is created with status `PENDING_APPROVAL` (ready for Suite 8 Ad Moderation).

---

### Suite 6: Guest Property Detail & Booking Checkout (`/properties/[id]`)
Sign in as a **verified Guest** account (different from the Host account that owns the listing).

- [ ] **6.1 Listing Display:** Verify cover photo & gallery, bedrooms/beds/bath breakdown, amenities, cancellation policy description, and host profile link.
- [ ] **6.2 Booking Calendar & Price Breakdown:**
  - Confirm blocked dates (manual blocks or existing bookings) cannot be selected.
  - Try selecting fewer nights than `minNights` → verify validation message.
  - Select valid future dates (e.g., 3 nights starting 2 weeks out) and verify itemized subtotal: Nightly rates (including weekend/seasonal rates if set) + Cleaning Fee + Service Fee + Taxes.
  - Compare Service Fee between a **Free Guest** and a **Guest Plus** account to confirm the member fee discount applies.
- [ ] **6.3 Negative Payment Tests (Must NOT Confirm Booking):**
  - Attempt checkout with **Declined Card** (`4000 0000 0000 0002`) → verify clear error, booking not confirmed, dates remain available.
  - Attempt checkout with **Insufficient Funds** (`4000 0000 0000 9995`) → verify error.
  - Attempt checkout with **3DS Card** (`4000 0027 6000 3184`) → test clicking **Fail** in the 3DS test popup (booking fails cleanly), then retry and click **Complete** (booking succeeds!).
- [ ] **6.4 Happy-Path Booking:** Complete a reservation using Visa `4242 4242 4242 4242`. Confirm success state, redirect to `/trips`, and revisit `/properties/[id]` to verify those booked dates are now **immediately locked/unavailable** on the calendar.
- [ ] **6.5 Message Host (`/messages`):** Send a message to the host from the property page and confirm it appears in both Guest `/messages` and Host `/dashboard?tab=messages`.

---

### Suite 7: Guest Trips, Journals, Reviews & Cancellations (`/trips`)
- [ ] **7.1 Booking List & Street Address Reveal:** Confirm your booked stay appears under `/trips` with status **Reserved** and the exact street address revealed.
- [ ] **7.2 Trip Journal & AI Journal Assistant:**
  - Open **Trip Journal** for a booking, enter a title and rich-text notes, and save.
  - Test **AI Journal buttons** (`Draft Journal`, `Polish Writing`, `Top Highlights`, `Day-by-Day Recap`):
    - *Free Guest:* Must show Guest Plus upgrade callout.
    - *Guest Plus:* Confirm AI generates/polishes content cleanly.
  - Toggle sharing ON, copy the public share URL (`/trips/shared/[slug]`), and open it in an **Incognito** window to verify it loads publicly without sign-in.
- [ ] **7.3 Leave a Review:** On an eligible stay, submit a star rating (1–5) and written review. Verify the review displays on `/properties/[id]`.
- [ ] **7.4 Cancel Booking:** Click **Cancel Reservation** on a test booking, review the cancellation policy refund summary, confirm cancellation, and verify status flips to **Cancelled** and dates release on the property calendar.

---

### Suite 8: Platform Admin Console — All Tabs (`/admin`)
- [ ] **8.1 Access Control:** Visit `/admin` while signed in as a non-admin Guest or Host. Confirm `"Administrator Access Required"` appears and no admin data loads.
- [ ] **8.2 Tab Navigation (as Admin):** Verify all tabs load cleanly and sync `?tab=...` in the URL:
  1. **Platform Pricing:** Update a setting (e.g., Featured Property monthly price or Booking service fee %) → click **Save Pricing** → refresh and confirm persisted (restore original value after testing!).
  2. **Discounts & Groups:** Create a test user group or individual email fee discount → verify it saves and can be deleted cleanly.
  3. **System Banners:** Create a scheduled/active System Banner (try `INFO` or `CELEBRATION` tone) → refresh `/` and `/search` to confirm the live banner renders at the very top of the page → deactivate/delete the test banner afterward.
  4. **Cancellation Policies:** Inspect Flexible / Moderate / Strict terms, save an update, verify the updated description reflects on `/properties/new` (Tab 4), then restore original values.
  5. **Ad Moderation:** Verify the amber pending count badge matches pending ads. Approve (or Reject) the campaign created in Suite 5.6 → verify badge count drops and approved ad displays in its target ad slot.
  6. **AI Knowledge Base:** Click **Seed Defaults** (if empty) or add a test RAG document (e.g., *"QA Test Policy: Check-in is 4 PM"*) → wait for embedding save → ask the global AI Chat Drawer about it to confirm retrieval → delete the test doc.
  7. **Test Tools (Staging/Dev Only):** If the **Test Tools** tab is visible, simulate an external Airbnb or Vrbo booking conflict for a test property and confirm those dates appear blocked on `/properties/[id]`.

---

### Suite 9: Responsive UI, Edge Cases & Polish
- [ ] **9.1 Mobile Layout (`390×844`):** Spot-check `/`, `/search`, `/properties/new` (horizontal tab scrolling + Guide Me modal), `/properties/[id]` (calendar + checkout form), `/dashboard`, and `/admin`. Ensure no text overlaps, no cut-off submit buttons, and no horizontal page overflow.
- [ ] **9.2 Invalid / 404 Routes:** Visit `/this-page-does-not-exist` and confirm the 404 page renders cleanly with a working link back to the app.
- [ ] **9.3 Browser Refresh & Back Button:** Refresh on tabbed routes (`/dashboard?tab=messages`, `/properties/new?tab=pricing`, `/admin?tab=ads`) and confirm the active tab persists cleanly without flashing errors.

---

## 4. Bug Report Template & Severity Levels

### Severity Definitions
- **P0 — Blocker:** Crash, blank white screen, login broken, payment fails with valid test card, double-booking allowed, or security/role bypass (e.g., non-admin accessing `/admin` or Free user bypassing Host Plus paywall).
- **P1 — Critical:** Major workflow broken with no workaround (e.g., cannot save draft property, cannot complete Stripe Connect, cannot cancel booking).
- **P2 — Major:** Feature misbehaves or shows wrong data/calculation, but a workaround exists (e.g., filter doesn't reset, wrong badge count, broken tab auto-jump).
- **P3 — Minor / Cosmetic:** Visual alignment, typo, mobile spacing, or minor wording issue.

### Copy-Paste Bug Report Format
```markdown
**Title:** [Short summary — e.g., "List Your Property: Pricing tab badge doesn't clear after setting AI Min Floor"]
**Severity:** P0 / P1 / P2 / P3
**Environment:** Staging URL · Browser & Version · Desktop or Mobile (viewport px)
**Account / Role:** Free Guest / Guest Plus / Free Host / Host Plus / Admin
**Page URL:** e.g., /properties/new?tab=pricing

**Steps to Reproduce:**
1. ...
2. ...
3. ...

**Expected Result:**
...

**Actual Result:**
...

**Evidence:**
- Screenshot or screen recording attached
- DevTools Console errors (if any):
- Failed Network request URL + HTTP status code (if any):
```
