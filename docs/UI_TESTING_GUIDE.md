# Vacation Marketplace (TheCoop) — UI QA Testing Guide

> **Audience:** Contract / QA Engineers testing the Vacation Marketplace web application UI.
> **Goal:** Verify all Guest, Host, Plus Member, Impersonation, and Admin workflows end-to-end across desktop, tablet, and mobile browsers before production release.
> **Google Doc (Live QA Copy):** [Vacation Marketplace — UI QA Testing Guide](https://docs.google.com/document/d/1SIQ6wx4-tZ7cM1cKxujmi-DaB7i8NWjBUYI7KXqs-pk/edit) *(Doc ID: `1SIQ6wx4-tZ7cM1cKxujmi-DaB7i8NWjBUYI7KXqs-pk`)*

> [!CAUTION]
> **NEVER use real credit cards, real bank accounts, or real Social Security Numbers.** Only use the official Stripe Test Mode credentials and test data in Section 2 below.

---

## 1. Test Environment & Access

Staging URLs, test accounts, Firebase test phones, and bug tracker details for QA testing:

| Item | Value |
| :--- | :--- |
| **App URL (Staging / Test)** | `https://coop-web-1030984608933.us-west4.run.app/` *(or `http://localhost:3000`)* |
| **API Base URL** | `https://coop-api-1030984608933.us-west4.run.app/api` *(or `https://coop-api-zajn2lqr4a-wn.a.run.app`)* |
| **Admin Test Account** | Email: `mdcoopir@gmail.com` · Password: `noneOfYourBusiness1!` |
| **Impersonation Tester Account** | Email: `________________` · Password: `________________` |
| **Host Plus Test Account** | Email: `Same` · Password: `noneOfYourBusiness1!` |
| **Free Host Test Account** | Email: `testuser1@cooperonlinesolutions.com` · Password: `noneOfYourBusiness1` |
| **Guest Plus Test Account** | Email: `testuser1@cooperonlinesolutions.com` · Password: `noneOfYourBusiness1` |
| **Free Guest Test Account** | Email: `mdcoopir@gmail.com` · Password: `noneOfYourBusiness` |
| **Firebase Test Phone #1 + OTP** | Phone: `+1 555-010-0001` · Code: `123456` |
| **Firebase Test Phone #2 + OTP** | Phone: `+1 555-010-0002` · Code: `123456` |
| **Firebase Test Phone #3 + OTP** | Phone: `+1 555-010-0003` · Code: `123456` |
| **Firebase Test Phone #4 + OTP** | Phone: `+1 555-010-0004` · Code: `123456` |
| **Bug Tracker / Slack Channel** | `https://github.com/mdcoopir-cos/VacationMarketPlace-QA/issues` |

> [!TIP]
> **Tip for QA Leads (SMS Verification & Impersonation):**
> - Vacation Marketplace requires US (`+1`) SMS OTP via Firebase Phone Auth before a user can book, list a property, or buy ads. Add 2–5 **Test Phone Numbers** in **Firebase Console → Authentication → Sign-in method → Phone → Phone numbers for testing** (e.g., `+1 650-555-0101`, OTP `123456`) so testers can verify new accounts without US SIM cards.
> - In **Admin Console → Users & Roles**, you can grant testers the **Impersonate Users** permission (*Test environment only*) so a single tester login can switch seamlessly between Free Guest, Guest Plus, Free Host, and Host Plus accounts from the top-right user menu.

### Required Browser & Viewport Coverage
Test core flows across at least:
- **Desktop:** Latest Chrome (primary), plus spot-checks on Firefox / Safari / Edge (`1440×900` and `1280×720`)
- **Tablet & Mobile:** Responsive viewport or real device (`768×1024` tablet and `390×844` iPhone / Android mobile portrait) — verify responsive grid tabs (no awkward horizontal tab scrolling), modal sizing, chat view, and checkout usability.
- **DevTools Open:** Keep Chrome DevTools **Console** and **Network** tabs open during testing. Any uncaught JS error or unexpected `500` API response should be logged as a bug.

---

## 2. Fake Payment Credentials & Copy-Paste Test Data

### A. Stripe Test Credit Cards (Bookings, Subscriptions, Listing Boosts & Self-Serve Ads)
*(Note: PayPal and Venmo checkout options are currently hidden until business account onboarding is enabled; test Stripe Card checkout.)*

For **every** card below, use:
- **Expiration Date:** Any valid future date (e.g., `12/34`)
- **CVC / Security Code:** Any 3 digits (e.g., `123`), or any 4 digits for Amex (e.g., `1234`)
- **ZIP / Postal Code:** Any 5-digit US ZIP (e.g., `65616` or `86336`)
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
| **Bank Account Number (Payout Failure)** | `000111111116` *(optional negative test — also surfaces in Admin Finance Failed Payouts)* |
| **ID Document Upload (if prompted)** | Click **"Use test document"** on Stripe's test screen |

---

### C. Copy-Paste Sample Property Data (for Creating Test Listings)

- **Sample Property A (2-Line Address / Unit Test — Branson, MO):**
  - **Address:** `257 Clubhouse Dr #13, Branson, MO 65616` → Verify `#13` populates **Address Line 2** and AI lookup detects **1 bedroom / 1 bathroom**.
  - **Base Rate:** `165` · **Cleaning Fee:** `95` · **Security Deposit:** `200`
- **Sample Property B (Sedona, AZ):**
  - **ZIP:** `86336` · **Street:** `123 Canyon View Rd` · **City:** `Sedona` · **State:** `AZ` · **Country:** `US`
  - **Headline:** `Red Rock Modern Desert Retreat with Private Hot Tub`
  - **Description:** `Enjoy panoramic red rock views from this newly updated 2-bedroom Sedona retreat. Includes a private hot tub, full chef's kitchen, fast Wi-Fi, EV charger, and easy access to Oak Creek trails.`
  - **Base Rate:** `245` · **Cleaning Fee:** `125` · **Security Deposit:** `300`
- **Sample Property C (Kissimmee, FL):**
  - **ZIP:** `34747` · **Street:** `2546 Renshaw St` · **City:** `Kissimmee` · **State:** `FL` · **Country:** `US`
  - **Headline:** `Disney-Area Resort Condo with Private Pool & Water Park`
  - **Description:** `Family-friendly 2-bedroom vacation condo minutes from Orlando theme parks. Features a private heated plunge pool, complimentary resort water park access, themed kids bedroom, and free parking.`
  - **Base Rate:** `180` · **Cleaning Fee:** `110` · **Security Deposit:** `250`
- **Sample Photos:** Use 3–5 clean `.jpg` / `.png` / `.webp` house images (under 5 MB each).

---

## 3. End-to-End Test Suites

Mark each test **PASS / FAIL / BLOCKED** and file a bug report (Section 4) for any failure.

### Suite 1: Authentication, Verification, Communication Preferences & Session Security (`/register`, `/login`, `/account/verify`)
- [ ] **1.1 New Account Sign-Up (`/register`):** Create a new account with email & password. Verify live password policy checklist (12–128 characters, uppercase, lowercase, number, and special character) and invalid email inline errors. Test Google Sign-In popup (if enabled).
- [ ] **1.2 Sign-In, Password Reset & Session Timeouts (`/login`):**
  - Log out and sign back in with email/password. Test wrong password error message and **"Forgot password"** flow.
  - Verify **Session Expiry Alerts** by visiting `/login?expired=idle` and `/login?expired=absolute` (confirm distinct idle vs. absolute expiry banners).
  - *(Long-running / spot check)* Confirm the **Session expiring soon** modal appears 5 minutes before the 30-minute idle timeout (showing live `M:SS` countdown with **Continue Session** and **Sign Out** buttons; absolute 12-hour timeout hides **Continue Session**).
- [ ] **1.3 Verification Gate Enforcement:** Before verifying email & phone, try visiting `/properties/new`, `/dashboard/ads`, or booking on `/properties/[id]`. Confirm a clear warning banner blocks the action and links to `/account/verify`.
- [ ] **1.4 Profile, Home Address & ID Verification (`/account/verify`):**
  - Fill out profile details and test birth date validation (under 18 must be rejected).
  - **Home Address Autocomplete & Address Line 2:** Enter a ZIP first, type a street address with a unit (e.g., `257 Clubhouse Dr #13`), test autocomplete / **Derive City & State**, and confirm the unit number splits cleanly into **Address line 2 (optional)**.
  - Test **Email Verification** button.
  - Test **SMS Phone Verification** using a US `+1` Firebase test number + 6-digit OTP code from Section 1. Test an invalid 6-digit code first to verify error handling, then enter the valid code (`123456`).
  - Select **Vacation Experiences** preferences and save.
  - **Admin Role Lock (as Admin):** Confirm the role dropdown is replaced with a locked **Platform Administrator** (`ADMIN`) card so an admin cannot accidentally self-downgrade.
  - Test **Password & Security** card: change password (verify mismatch/short-password errors, then valid current + new password update) and test the **"Forgot current password? Email reset link"** shortcut (or Google-only setup email flow).
  - Confirm verified badges update and gated pages unlock.
- [ ] **1.5 Communication Preferences & Notification Opt-In/Opt-Out (`/account/verify`):**
  - Select/deselect channels across **In-App Chat**, **Text (SMS)**, **Email**, and **Phone Call**.
  - Verify the #1 channel shows the **`★ Preferred`** badge and clicking **Make Preferred** on another checked channel promotes it to #1.
  - Enter an **Optional Contact Note (shown to hosts)** (max 200 characters; verify >200 characters is rejected).
  - Toggle **Allow Email notifications for host messages** and **Allow Text (SMS) notifications for host messages**, save, refresh, and confirm preferences persist (used later in Suite 5.6 to verify host messaging display and opt-out enforcement).

---

### Suite 2: Home, Search, Filters, Banners & Global AI Assistant (`/`, `/search`)
- [ ] **2.1 Home Page Hero Search & Value Positioning (`/`):** Verify **0% Host Commission / Lower Guest Fees** messaging, **Works With OwnerRez & PriceLabs** callouts, and public **List Your Property** link in the top NavBar. Enter a destination city, check-in/check-out dates, and guest count → click Search. Confirm redirect to `/search?...` with filters pre-filled, and verify Featured Stays and Vacation Experiences carousel render cleanly.
- [ ] **2.2 Progressive SSE Location & Radius Search (`/search`):**
  - Search by City/State (e.g., `Sedona, AZ`), 5-digit ZIP (`86336`), and exact street address. Confirm VMP properties load immediately while external Airbnb/Vrbo previews stream in progressively, and verify the browser `<title>` dynamically reflects the searched destination/experience.
  - When check-in and check-out dates are entered, verify VMP cards display the **estimated pre-tax stay total** (`~$X est. (N nt, pre-tax)`) and **`Lower fees`** badge.
  - Verify an active VMP property that is blocked for your selected dates is **not** duplicated as an available external preview.
  - **Seasonal Cover Photo:** Search with a `checkIn` date falling inside a property's configured Photo Season (from Suite 4.10) and confirm its seasonal hero photo appears on the search card.
- [ ] **2.3 Filters & Sorting:** Combine Vacation Experience carousel pills, Check-In/Out dates, Guest count, Max Price, and Amenity toggles (`Fast Wi-Fi`, `Pool`, `Hot Tub`, `Pet Friendly`, etc.). Test every Sort dropdown option (`Recommended`, `Distance`, `Price: Low to High`, `Price: High to Low`, `Most Guests`, `Most Bedrooms`). Click **Reset** and confirm all filters clear.
- [ ] **2.4 Featured Properties & External Previews:** Verify featured listings display their Featured highlight at the top of search results. If external Airbnb/Vrbo preview results appear, click one to verify the preview modal opens cleanly.
- [ ] **2.5 Ad Slots, Ad-Free Check & Multiple System Banners:**
  - As a Free user, verify sponsored/ad banners (`HOME_HERO`, `SEARCH_TOP`, property detail slots) render cleanly without overlapping content.
  - As a standalone **Ad-Free Browsing** subscriber, verify ad banners are hidden across Home, Search, and Property Detail pages.
  - When multiple System Banners are active (Suite 8.2.5), confirm all active banners render in tone priority order (`ALERT > WARNING > CELEBRATION > INFO > SUCCESS`) and can be dismissed individually for the session.
- [ ] **2.6 Global AI Assistant Drawer (`AI Assistant` in Top NavBar):**
  - *Free User:* Click **AI Assistant** in the top navigation bar → confirm the **Unlock Vacation Marketplace AI Assistant** upgrade callout blocks chatting and links to `/account/subscription`.
  - *Guest Plus / Host Plus:* Ask a policy question (e.g., *"How do security deposits and cancellations work?"*) and a property search question → confirm answers stream cleanly and **New Chat** resets the thread.
  - *Host Plus Action Confirmation:* Ask the AI to block future dates on one of your owned properties → verify an inline confirmation card appears with **Approve** and **Cancel**. Test **Cancel** first (no block created), then retry and click **Approve** → confirm the block appears on `/dashboard/calendar`. *(Negative: verify Free Host / Guest Plus does not get host calendar-blocking tools.)*

---

### Suite 3: Memberships & Subscriptions (`/account/subscription`)
- [ ] **3.1 Plans & Billing Interval Toggle:** Toggle between **Annual** and **Monthly** billing. Verify prices update accurately for all three independent plans: **Guest Plus**, **Host Plus**, and standalone **Ad-Free Browsing** *(confirm Ad-Free is separate and not bundled into Guest Plus or Host Plus)*.
- [ ] **3.2 Subscribe Checkout (Success & Instant Sync):** Click **Choose Host Plus** (or **Choose Guest Plus** / **Choose Ad-Free**) and complete checkout using Visa `4242 4242 4242 4242`. Confirm redirect back with `?status=success`, green welcome banner, immediate active status, and test the **Sync Membership Status** button. Verify attempting to re-subscribe to an already-active plan is blocked cleanly.
- [ ] **3.3 Subscribe Checkout (Cancelled) & 100% Fee-Waived Activation:**
  - Start checkout for another plan, click Back / Cancel on Stripe Checkout, and confirm clean return with no crash and plan unchanged.
  - *(Optional with Admin Discount)* If a test account has a 100% email/group discount configured in `/admin?tab=discounts`, verify checkout activates immediately without redirecting to Stripe.
- [ ] **3.4 Stripe Billing Portal:** Click **Manage Billing & Plans** and verify Stripe Customer Portal opens cleanly.

---

### Suite 4: List & Edit Your Property — All 6 Tabs, AI Wizards, Calendar & Seasonal Photos (`/properties/new`, `/properties/edit/[id]`)
Test this suite once as a **Free Host** (to verify Host Plus gating) and once as a **Host Plus** member.

- [ ] **4.1 6-Tab Responsive Grid Bar & Live Missing-Info Indicators:**
  - Verify all **6 tabs** appear in a responsive grid: **1. Location & Details**, **2. Space & Amenities**, **3. Pricing & Fees**, **4. Calendar**, **5. Policies & Sync**, **6. Photos**.
  - Confirm tabs missing required info show an **amber badge with the missing count**, hover tooltip listing missing fields, and the **"Needs info on this tab:"** helper strip right under the tabs.
  - As you fill in each required field on Tab 1, confirm items disappear from the strip in real time and the tab flips to a **green checkmark (`✓`)** when complete.
  - Verify Tab 4 (**Calendar**) shows **Optional** when empty and updates to a block count badge when blocks are added; verify Tab 6 (**Photos**) shows **Optional** when empty and updates to a green checkmark + photo count once images are added.
  - Verify **Previous / Next** buttons step through all 6 tabs and update `?tab=...` in the URL; verify switching tabs does **not** wipe out typed values or rich-text content.
- [ ] **4.2 Cross-Tab Validation on Submit:** Leave a required field empty on Tab 1 (e.g., Headline), switch to Tab 6, and click **Save Property Draft**. Confirm the page automatically jumps back to Tab 1 and shows a clear error banner.
- [ ] **4.3 Tab 1 — 2-Line Address Parsing, AI Listing Assistant & 3-Mode Importer:**
  - **2-Line Address / Unit Test (Sample Property A):** Enter ZIP `65616` and Street `257 Clubhouse Dr #13, Branson, MO 65616` → verify `#13` populates **Address Line 2 — Apt, Suite, Unit, or Building (Optional)** and City, State, Latitude, and Longitude derive accurately.
  - **AI Listing Assistant → Click `Generate Listing Details & Copy`:**
    - *Free Host:* Confirm Host Plus upgrade message appears.
    - *Host Plus:* Test the **Style Focus** selector and optional notes. Confirm headlines, descriptions, and detected Capacity & Amenities return (verify Sample Property A detects **1 bedroom / 1 bathroom**). On an untouched draft, confirm high/medium confidence capacity & amenities auto-apply to Tab 2 (or click **Apply Capacity & Amenities**).
    - **AI Photo Discovery (`Found Property Photos`):** Confirm discovered Google Street View / public web photos either auto-populate Tab 6 when 0 photos exist (**`Added to Photos Tab (#6)`** + **`View on Photos Tab (#6)`**) or allow selective import with photo-rights confirmation when photos already exist.
  - **Listing Importer (3 Modes):** Test **By Address** (Airbnb / Vrbo / Zillow buttons), **By Listing URL** (valid URL or invalid URL error handling), and **Paste Text & Photos** fallback mode.
- [ ] **4.4 Tab 2 — Space & Amenities:** Adjust Bedrooms/Bathrooms, add/edit/remove beds in **Bed Configurations** and confirm **Total Beds (Auto)** and **Max Guests (Auto)** recalculate live. Toggle Amenities and select up to 7 Vacation Experiences (verify an 8th cannot be selected).
- [ ] **4.5 Tab 3 — Get AI Price (Track Changes):**
  - Click **Get AI Price** next to Base Nightly Rate:
    - *Free Host:* Must be clickable and show `"To use this feature, you have to be a Host Plus member."` with an upgrade link.
    - *Host Plus:* Confirm Track Changes UI (`~~old~~ → new`) appears on **all 3 fields**: **Base Nightly Rate**, **Cleaning Fee**, and **Security Deposit**.
    - Test individual **Accept** (`✓`) and **Decline** (`✕`) buttons, **Accept All** / **Decline All**, and Conservative / Market / Premium positioning pills.
- [ ] **4.6 Tab 3 — "Guide Me" Interactive Pricing Wizard:**
  - Click **Guide Me** in the Nightly Rate & Fees header and step through Base Rate, Cleaning Fee, Security Deposit, Pricing Strategy, Min Stay, and Max Stay.
  - Verify every field shows all 5 blocks: **What It Is**, **How It's Used**, **AI Recommended Value**, **Why AI Recommends This**, and **When to Use Another Value**, plus **More details** / **Less details** toggles and **Use AI Value**.
  - Select **AI Smart Pricing Agent** (as Host Plus) and advance to **Optional: Advanced AI Customizations**:
    - Test **Customize Advanced AI Settings** → confirm advanced steps (including Auto-Calibration Mode, Weekend/Far-Out Floors, Dynamic Min Stay, Price Rounding, Day-of-Week adjustments, and Allowed Check-In/Check-Out Days) show `Optional` badge, **Skip Optional**, and **Finish Early**.
    - Test **Skip Optional Advanced Settings** → confirm it jumps straight to the final summary.
  - Test **Finish Later** mid-wizard → verify **Resume Guide** (with `Step X/Y` badge) and **Start Fresh** appear; refresh the page, click **Resume Guide**, confirm saved step and values persist, and finish with **Done — Return to Form**.
- [ ] **4.7 Tab 3 — Pricing Strategy Safety Rules & Recurring AI Seasonal Rates:**
  - Select **AI Smart Pricing Agent** and clear **Minimum Acceptable Price Floor** → confirm Tab 3 immediately shows an amber `1` badge (`AI Minimum Price Floor`) and blocks submission until filled (also verify Max Price cannot be set lower than Min Price Floor).
  - Add a seasonal rate override with **Repeat Annually** checked and (as Host Plus) test **Refresh AI Seasons**.
- [ ] **4.8 Tab 4 — Calendar (Draft Mode):** Open **4. Calendar**, add a draft Owner/Maintenance block, set a Custom Nightly Rate, and add a **No Check-In / No Check-Out Date Restriction** (try a US Holiday preset with **Repeat Annually** checked). Confirm the Tab 4 badge updates and persists when saving the draft.
- [ ] **4.9 Tab 5 — Policies & Sync:**
  - Choose a Cancellation Policy and test **Set as Default for New Listings** (confirm `Using Your Host Default` badge appears and pre-selects on the next new property).
  - Inspect **Property Management Mode (VMP vs. OwnerRez)** cards (`VMP Built-In Management` vs `OwnerRez Property Management` + optional OwnerRez iCal URL) and optionally enter a test Airbnb/Vrbo `.ics` URL.
- [ ] **4.10 Tab 6 — Photos, Ordering & Seasonal Photo Galleries:**
  - Upload 3–5 clean photos on Tab 6 (confirm first photo is marked Hero/Cover). Test `<` / `>` reordering, **Set Hero**, and **Delete**.
  - Under **Seasonal Hero Photo & Gallery Order**, click **Add Season**, test a quick preset (`Winter`, `Spring`, `Summer`, `Fall`, `Holiday`) or a year-wrapping window (e.g., `11/15 – 1/5`), assign a custom Hero photo and gallery order, and save. Confirm `Active Today` badge displays when today falls inside the season; test Edit and Delete.
  - Click **Save Property Draft** → confirm redirect to `/dashboard` with the new listing saved in `DRAFT` status.
- [ ] **4.11 Edit Property (`/properties/edit/[id]`):** Open the newly created property for editing. Confirm all **6 tabs** load with `?tab=...` URL sync, update the headline, cleaning fee, a calendar restriction, and a seasonal gallery, save, refresh, and verify all changes persisted.

---

### Suite 5: Host Dashboard — All 6 Tabs (`/dashboard`)
- [ ] **5.1 6-Tab Responsive Grid Navigation:** Switch across **Overview & Listings**, **PMS & Pricing**, **Calendar**, **Earnings & Taxes**, **Inbox & Auto-Messages**, and **Ad Manager**. Confirm URL updates (`/dashboard`, `/dashboard?tab=integrations`, `/dashboard/calendar`, `/dashboard/financials`, `/dashboard?tab=messages`, `/dashboard/ads`) and browser refresh keeps the active tab.
- [ ] **5.2 Stripe Connect Payout Onboarding:** Click **Complete Payout Setup**, complete the Express onboarding flow using Section 2B test data (`000-000-0000`, OTP `000000`, DOB `01/01/1901`, SSN `0000`, Routing `110000000`, Account `000123456789`). Confirm status updates to Connected / Payouts Enabled. *(Optional negative test: onboard a secondary host with Payout Failure bank account `000111111116` to verify Failed Payout surfacing in Admin Finance.)*
- [ ] **5.3 Listing Lifecycle, Defaults & AI Trip Highlights (`Overview & Listings`):**
  - Confirm a new draft shows the dashed amber card with **`DRAFT · NOT LISTED`**, **Preview & Test**, and **Publish Live** buttons.
  - Switch your test property from **DRAFT → ACTIVE** (verify publishing is blocked if Stripe Connect onboarding is incomplete). Test **Pause** and **Reactivate**.
  - Test **Inline Pricing Strategy**, **Default Pricing Strategy**, and **Default Cancellation Policy** cards.
  - Test **Feature ($X/mo)** Stripe checkout with Visa `4242...` → confirm Featured badge activates.
  - Test **AI Trip Highlights**: *Free Host* sees Host Plus upgrade gate; *Host Plus* extracts highlights from shared guest Trip Journals, selects up to **8**, and saves (verify display on `/properties/[id]`).
  - **Archive Protection & Restore:** Attempt to **Remove** a property that has an active/upcoming confirmed stay → confirm it is blocked (`409 Conflict`). On a listing without active bookings, test **Remove** (confirm 3-year archive retention warning and automatic Featured subscription cancellation) and **Restore** from Archived Listings.
- [ ] **5.4 Multi-Property Host Calendar, Date Restrictions & Change Requests (`/dashboard/calendar`):**
  - Select multiple properties via checkboxes (plus **Select All**) and confirm overlaid color-coded booking/block timeline bars render cleanly.
  - Click open dates to test all 3 actions: **Block Dates** (and one-click **Unblock**), **Set Custom Nightly Rate** (and remove), and **Check-In / Check-Out Date Restrictions** (`No Check-In`, `No Check-Out`, `Repeat Annually`, custom label, and **US Holiday Presets**, up to 31-day range). Verify booked guest stays display guest details on click and cannot be deleted as manual blocks.
  - **Reservation Date Change Requests (`HostChangeRequestsCard` + Calendar tab amber badge):** After a guest submits a date-change request (Suite 7.2), verify the amber count badge on the **Calendar** tab and the pending request card showing old vs. new dates, guest count, price delta / refund, and guest note. Test **Decline** (original dates stay intact, guest notified) and **Approve Date Change** (calendar & booking update, auto-refund triggers if price dropped, decision logs in **Recent Decisions**, and automated message posts in chat).
- [ ] **5.5 Earnings & Taxes (`/dashboard/financials`):**
  - Test date presets (`YTD`, `Last 90 Days`, `This Month`, `Last Month`, `Last 12 Months`, `Last Year`), custom From/To dates, and Property filter.
  - Verify Net Earnings, Paid vs. Held Payouts, Tax Collected, Occupancy %, ADR, RevPAR, and **AI Dynamic vs. Manual Pricing** comparison render without errors.
  - Add, toggle active/inactive, and delete **Local Tax Rules** (`PERCENTAGE` with `Applies to Cleaning Fee`, `FLAT_PER_NIGHT`, `FLAT_PER_STAY`).
  - Download and inspect all **3 CSV exports** (`bookings` ledger, `taxes`, `monthly`).
- [ ] **5.6 Real-Time Inbox, Multi-Channel Delivery & Custom Auto-Messages (`/dashboard?tab=messages`, `/messages`):**
  - **Real-Time SSE Chat & Read Receipts:** Open Guest (`/messages`) and Host (`/dashboard?tab=messages`) in two separate browser windows/profiles. Send messages back and forth — verify instant live delivery without refreshing, day dividers, **Sent** → **Seen** read receipts, Enter-to-send (`Shift+Enter` for newline), and live NavBar unread badge updates.
  - **Guest Communication Preferences & Contact Reveal:** Verify the Host thread header displays the guest's **`★ Preferred`** channel, **`Also OK`** channels, and custom contact note. Confirm direct **Call** / **Direct Email** contact details are **hidden on pre-booking inquiries** and **revealed once `CONFIRMED`/`COMPLETED`**.
  - **Multi-Channel Reply Delivery (`Deliver via:`):** Verify **Email** and **Text (SMS)** checkboxes auto-preselect based on the guest's #1 preferred channel, show a non-blocking warning if choosing a non-preferred channel, and respect guest opt-outs from Suite 1.5 (e.g., `SKIPPED_OPT_OUT` / `SKIPPED_UNVERIFIED` or `Emailed` / `Texted` delivery footers).
  - **Host Plus `AI Draft Reply`:** Verify *Free Host* sees an anchored Host Plus upgrade callout, while *Host Plus* generates a contextual draft reply (with optional host note).
  - **Automated Messages Sub-Tab (`automations`):**
    - Test scope switching (`All My Properties (Global Default)` vs. per-property override) and edit the 4 starter triggers (`Booking Confirmed`, `Pre-Check-In`, `Mid-Stay Check-In`, `Post-Checkout`) with merge tags (`{{guest_name}}`, `{{address}}`, etc.) and Email/SMS toggles.
    - **Custom Triggers:** Click **Add Custom** / **Create Custom Trigger** (test anchor event, hours/days offset, `minStayNights`, presets, and Host Plus **AI Template Drafter**). Verify negative offset on `BOOKING_CONFIRMED` is rejected (`400`) and max limit is 20 custom triggers.
    - **Due Messages Queue:** Click **Review Due Messages**, inspect due items, toggle checkboxes, and test selective dispatch.
- [ ] **5.7 Self-Serve Ad Manager (`/dashboard/ads`):**
  - Create a paid banner campaign (select placement e.g., `SEARCH_TOP`, upload banner image — passes automated PG-13 check — enter title & target URL, pay with Visa `4242...`). Confirm campaign status is **`PENDING_REVIEW`** (or $0.00 waived straight to `PENDING_REVIEW` if 100% admin-discounted).
  - Test **Modify** on an existing campaign: confirm title/URL/image can be edited, placement/dates are editable only while `PENDING_PAYMENT` (blocked on `PENDING_REVIEW`/`ACTIVE`), and modifying a `REJECTED` ad automatically resubmits it to `PENDING_REVIEW`.
  - Test **Cancel** (confirm full refund before start or prorated refund mid-flight) and **Delete** (with confirmation).
- [ ] **5.8 PMS & Pricing Integrations — OwnerRez, PriceLabs & Roadmap (`/dashboard?tab=integrations`):**
  - Toggle **Account Default Property Management Mode** (`OwnerRez Property Management` vs. `VMP Starter Tools (For Solo Hosts Without a PMS)`) and verify it saves across refresh.
  - **OwnerRez Direct API Connection (OAuth 2.0) & 1-Click Import:** Click **Connect OwnerRez** / **Disconnect** (if OAuth keys are not yet configured in staging, confirm graceful `2-Way iCal Ready · OAuth Keys Not Set Yet` status and expandable **OAuth Setup Details**). When connected, verify unlinked OwnerRez properties appear in the **1-Click Import from OwnerRez** card and clicking **Import as Draft** creates a pre-filled `DRAFT` listing linked to OwnerRez.
  - Per-property OwnerRez: switch a listing between **VMP Managed** and **OwnerRez Managed**, copy the persistent **VMP Calendar Export URL** (`.ics`), test OwnerRez iCal URL validation (`https://` on `ownerrez.com` / `orez.io`), and test **Save Mode** / **Save & Sync** and **Sync Now** (syncs both calendar blocks and OwnerRez spot rates). Confirm `OwnerRez Managed` badge appears on Overview and VMP `AI_DYNAMIC` pricing is deferred.
  - **PriceLabs Direct Dynamic Pricing:** Enter a PriceLabs account email or user token and click **Connect PriceLabs**, toggle **Enable PriceLabs Sync** on a listing (confirm `PriceLabs Synced` badge on Overview), inspect **Partner Webhook URL** (`sync_url`), and test **Disconnect**.
  - **Coming Soon PMS Partners:** Confirm **Hospitable**, **Hostaway**, **Guesty**, and **Lodgify** cards render cleanly.

---

### Suite 6: Guest Property Detail, Draft Dry-Run & Booking Checkout (`/properties/[id]`)
Sign in as a **verified Guest** account (different from the Host account that owns the listing) for Tests 6.2–6.6.

- [ ] **6.1 Host Draft / Paused Preview & Dry-Run Booking Simulator:**
  - As the **Host** (or Admin), open a `DRAFT` or `PAUSED` listing via **Preview & Test** → confirm the amber **`DRAFT PREVIEW & TEST MODE`** (or `PAUSED PREVIEW & TEST MODE`) banner appears with the **4-item Readiness Checklist** (`Title & Description`, `Cover Photo`, `Nightly Pricing`, `Stripe Payouts`), **Edit Listing**, and **Publish Live**.
  - Click **Test Booking Flow (Dry Run)** → verify **Simulated Checkout** (`Dry Run — No Charge`, showing Guest Total, Estimated Host Payout, Service Fee, and Taxes) → click **Simulate Successful Payment** → confirm **Simulated Booking Confirmed** → click **Reset Test** (verify no real card charge and dates remain unblocked).
  - Open the same `DRAFT` property URL in an Incognito window or as a different **Guest** → confirm it returns **404 / Not Found** (invisible to guests).
- [ ] **6.2 Listing Display, Seasonal Gallery & AI Trip Highlights:** Verify cover photo & gallery, **`{Season} Gallery`** badge when `?checkIn=YYYY-MM-DD` falls inside a configured Photo Season, per-room **Where You'll Sleep** bed breakdown, amenities, cancellation policy description, host profile link, and **What customers are saying** AI Trip Highlights (if selected by host).
- [ ] **6.3 2-Month Booking Calendar, Date Restrictions & Price Breakdown:**
  - Confirm two consecutive months render alongside typed `MM/DD/YYYY` inputs, blocked dates cannot be selected, and selecting fewer nights than `minNights` shows a validation message.
  - **Date Restrictions Enforcement:** Confirm amber-bordered **No Check-In** and **No Check-Out** dates block starting or ending a stay on those dates (with clear tooltip/error), while **staying through** a restricted date (checking in before and out after) **succeeds**.
  - Select valid future dates (e.g., 3 nights starting 2 weeks out) and verify itemized subtotal: Nightly rates (weekend/seasonal/weekly-monthly discounts if set) + Cleaning Fee + itemized **Local Property Taxes** + Service Fee + **0% host commission** fee-transparency callout + Security Deposit note *(not collected by the platform)*.
  - Compare Service Fee between a **Free Guest** (shows Guest Plus savings callout) and a **Guest Plus** account to confirm the member fee discount applies.
- [ ] **6.4 Payment Methods, Abandonment & Negative Payment Tests (Must NOT Confirm Booking):**
  - Confirm **PayPal and Venmo buttons are currently hidden** (until PayPal business onboarding is enabled) and **Stripe Card / Express Checkout** renders cleanly.
  - Start checkout and click **Cancel Checkout & Release Dates** → confirm the pending booking cancels and dates immediately unlock on the calendar.
  - Test negative Stripe cards from Section 2A: **Generic Decline** (`4000...0002`), **Insufficient Funds** (`4000...9995`), **Expired Card** (`4000...0069`), **Incorrect CVC** (`4000...0127`), and **Lost / Stolen Fraud** (`4000...0341`) → verify clear errors, booking **NOT** confirmed, and dates remain available.
  - Test **3D Secure Card** (`4000 0027 6000 3184`) → click **Fail** in the 3DS popup first (booking fails cleanly), then retry and click **Complete** (booking succeeds!).
- [ ] **6.5 Happy-Path Booking:** Complete reservations using Visa `4242...`, Mastercard `5555...`, and Amex `3782...` (4-digit CVC). Confirm success state, redirect to `/trips`, immediate calendar lock on `/properties/[id]`, and `BOOKING_CONFIRMED` auto-message delivery (if configured).
- [ ] **6.6 Message Host (`/messages`):** Send a pre-booking inquiry from the property page and confirm it appears in real time in both Guest `/messages` and Host `/dashboard?tab=messages`. *(Negative: as a Host, confirm you cannot start a pre-booking inquiry on your own property.)*

---

### Suite 7: Guest Trips, Reservation Edits, Journals, Reviews & Cancellations (`/trips`)
- [ ] **7.1 Trips Sections & Full Street Address Reveal:** Confirm stays are grouped into **Current Trips** (`Happening Now`, when active), **Upcoming Reservations**, and **Past & Completed Stays**, and that confirmed stays reveal the full street address **including Address Line 2 / unit number**.
- [ ] **7.2 Edit Reservation & Date-Change Requests:**
  - Click **Edit Reservation** on an upcoming confirmed stay.
  - **Guest Count Edit (Instant):** Change only the guest count (within `1..maxGuests`) and click **Save Reservation** → confirm immediate update without host approval and automated chat notice to host. *(Negative: verify `< 1` or `> maxGuests` is rejected.)*
  - **Date Change Request (Host Approval):** Select new available dates (confirm calendar allows overlapping the booking's own existing dates), verify the live **Price Delta** preview (`Current Total` vs. `Proposed New Total`, surcharge or refund), add an **Optional Note to Host**, and click **Request Date Change (Host Approval)** → confirm `PENDING` status pill appears while original dates remain locked.
  - Click **Withdraw** on the pending request → confirm status clears, then submit a new date-change request to test Host approval/decline in Suite 5.4.
  - *Negative checks:* Verify submitting a second request while one is `PENDING` is blocked (`409`), blocked/restricted dates cannot be requested, `minNights`/`maxNights` rules are enforced, and date edits on or after check-in are rejected.
- [ ] **7.3 Trip Journal (`Document & Share Trip`) & AI Journal Assistant:**
  - Click **Document & Share Trip** for a booking, enter a title and rich-text notes, and confirm live save badge (`Saving...` → `Saved`).
  - Test all 4 **AI Journal buttons** (`Draft Journal`, `Polish Writing`, `Top Highlights`, `Day-by-Day Recap`):
    - *Free Guest:* Must show Guest Plus upgrade callout.
    - *Guest Plus:* Confirm AI generates/polishes content cleanly.
  - Toggle sharing **ON**, copy the public share URL (`/trips/shared/[slug]`), and open it in an **Incognito** window to verify it loads publicly without sign-in. Toggle sharing **OFF** and confirm `/trips/shared/[slug]` now returns `404`.
- [ ] **7.4 Leave a Review:** Confirm leaving a review *before* check-out is blocked. On an eligible completed stay, submit a star rating (1–5) and written review (verify duplicate review for the same stay is blocked) and confirm the review displays on `/properties/[id]`.
- [ ] **7.5 Cancel Booking with Policy Reminder & Refund Preview:**
  - Click **Cancel Reservation** on an upcoming test booking → confirm the inline confirmation box displays the **Host's Cancellation Policy Reminder** (`FLEXIBLE` / `MODERATE` / `STRICT` badge + terms) and live **Estimated Refund** calculation.
  - Test **Keep Reservation** first (booking untouched), then click **Confirm Cancellation** → verify status flips to **Cancelled**, calendar dates release immediately, and any pending date-change request is auto-withdrawn. *(Negative: verify bookings on or after check-in date cannot be cancelled.)*

---

### Suite 8: Platform Admin Console — All 10 Tabs (`/admin`)
- [ ] **8.1 Access Control & Impersonation Guard:**
  - Visit `/admin` while signed in as a non-admin Guest or Host → confirm `"Administrator Access Required"` appears and no admin data loads.
  - Visit `/admin` while actively impersonating another user (Suite 9) → confirm `"Currently Impersonating Another User"` appears with **End Impersonation & Return to Admin**.
- [ ] **8.2 Tab Navigation & Feature Verification (as Admin):** Verify all 10 tabs render cleanly in a responsive grid and sync `?tab=...` in the URL:
  1. **Platform Pricing (`?tab=pricing`):** Update a setting (e.g., Featured Property monthly price, Ad-Free price, Booking service fee %, or **Guest Plus / Host Plus per-stream discount %**) → click **Save Pricing** → refresh and confirm persisted *(restore original value after testing!)*.
  2. **Platform Finance (`?tab=finance`):**
     - Test date presets (`This Month`, `Last 30 Days`, `This Quarter`, `YTD`, `Last Year`, `All Time`) and custom From/To date pickers.
     - Verify the **3 Live Treasury Buckets**: **Free & Clear Cash**, **Held for Fixed Obligations** (held host payouts + failed payouts owed + held occupancy taxes), and **Potential Obligations** (refundable service fees + pending ads + **Max Guest Refund Exposure Today**).
     - Verify **Failed Payouts Alert Banner** and **View Failed Payouts** filter (when failed payouts > 0).
     - Inspect Financial Activity Charts, Period KPIs, **Active Subscriptions & Boosts (`Est. MRR`)**, Monthly Breakdown, and **Booking Transactions & Payout Queue** (test search + Payout Status & Treasury Bucket filters).
     - Download and inspect all **3 CSV exports** (`Cash & Obligations CSV`, `Monthly CSV`, `Transactions CSV`).
  3. **Tax & 1099 (`?tab=tax`):**
     - Test tax-year presets (`This Tax Year (YTD)`, `Last Tax Year`, etc.) and custom dates.
     - Verify the 4 KPI cards, **Occupancy & Lodging Taxes by Jurisdiction** table, **Host Payouts & 1099-K Preparation** filters (`All Hosts`, `≥ $600`, `≥ $5,000`, `Missing Stripe Connect`) + search, **Active Listings Without Configured Tax Rules** warning table, and **Configured Property Tax Rules Audit**.
     - Download both CSV exports (**Tax Remittance CSV** and **Host 1099-K CSV**).
  4. **Discounts & Groups (`?tab=discounts`):** Create a test user group or individual email fee discount → verify it saves, applies accurately (taking the highest applicable % per fee stream), and can be deleted cleanly.
  5. **System Banners (`?tab=banners`):** Create, edit, schedule (`startsAt`/`endsAt` — verify `endsAt <= startsAt` is rejected), and delete multiple concurrent System Banners (test `INFO`, `WARNING`, `ALERT`, `CELEBRATION`). Schedule **4 overlapping banners** to verify the `> 3 overlapping banners` warning appears while still saving; confirm live rendering on `/` and `/search`, then deactivate/delete test banners.
  6. **Cancellation Policies (`?tab=policies`):** Inspect Flexible / Moderate / Strict terms and test validation rules (e.g., `partialRefundMinimumHours >= fullRefundHours` rejected; Strict-only grace period rejected on Flexible/Moderate). Save an update, verify it reflects on `/properties/new?tab=policies`, then restore original values.
  7. **Ad Moderation (`?tab=ads`):** Verify the amber pending count badge matches `PENDING_REVIEW` ads. Test **Reject** (confirm host can edit & resubmit in Suite 5.7) and **Approve** → verify badge count drops and approved ad displays in its target ad slot.
  8. **AI Knowledge Base (`?tab=knowledge`):** Click **Seed Defaults** (if empty) or add a test RAG document (e.g., *"QA Test Policy: Check-in is 4 PM"*) → wait for embedding save → ask the **AI Assistant** drawer (as a Plus member) about it to confirm retrieval → delete the test doc.
  9. **Users & Roles (`?tab=users`):** Search users by name or email, change a test user's **Account Role** (`Guest`, `Host`, `Guest & Host`, `Admin`) and toggle **`Impersonate User Role`** (`Enabled` / `Off`) → click **Save** → refresh and confirm persisted. *(Negative: verify your own row with the `You` badge cannot remove your own `ADMIN` role.)*
  10. **Test Tools (`?tab=tools`, Staging/Dev Only):** If visible, simulate an external Airbnb or Vrbo booking conflict for a test property and confirm those dates appear blocked on `/properties/[id]`.

---

### Suite 9: Test User Impersonation (*Test Environment Only*)
- [ ] **9.1 Permission Gate & Launching Impersonation:**
  - Confirm a standard user **without** `Impersonate User Role` does **not** see **Impersonate User** in the top-right dropdown.
  - Grant `Impersonate User Role` to a tester account in `/admin?tab=users`, open the top-right user menu → click **Impersonate User** (`Test` badge).
  - In the modal, search by name/email, verify Role + `Host Plus` / `Guest Plus` badges display, verify **`ADMIN` accounts are excluded**, and click **Impersonate** on a Free Guest, Guest Plus, Free Host, or Host Plus account.
- [ ] **9.2 Active Impersonation Banner & Behavior:**
  - Confirm redirect to `/dashboard` (for Host/Both) or `/search` (for Guest) and that the persistent yellow **`Test Impersonation`** banner appears at the top of every page (`Acting as <Name> (<email> · <ROLE>)` · `Original user: <email>` · **End Impersonation**).
  - Confirm listings, trips, messages, service fee discounts, and Plus paywalls match the **impersonated user**.
- [ ] **9.3 Security Guards & Ending Impersonation:**
  - Visit `/account/verify` while impersonating → confirm the info banner appears and **Email Verification**, **SMS OTP**, and **Password & Security** cards are hidden (credentials cannot be synced/modified while impersonating).
  - Visit `/admin` while impersonating → confirm the **End Impersonation & Return to Admin** guard renders.
  - Click **End Impersonation** (also test **Sign Out** while impersonating) → confirm the original account is cleanly restored and the yellow banner disappears.

---

### Suite 10: PG-13 Content Moderation (Text & Image Safety)
- [ ] **10.1 Profanity / Explicit Text Rejection (`422`):** Attempt submitting obvious profanity or explicit content across key user-generated fields and confirm each is blocked with a clear policy error:
  - Listing Headline / Description / Room Labels (`/properties/new`)
  - Photo Season Name (`/properties/new?tab=photos`)
  - Profile Name & Communication Preference Note (`/account/verify`)
  - Guest Review (`/trips`), Trip Journal Title/Body (`/trips`), and Date-Change Guest Note (`/trips`)
  - Direct Chat Message & Host Auto-Message Template (`/messages`, `/dashboard?tab=messages`)
  - Self-Serve Ad Campaign Title (`/dashboard/ads`)
- [ ] **10.2 Image Safety Verification:** Confirm clean property photos and ad banners pass upload verification, and (if using a safe QA test trigger image) confirm unsafe/inappropriate image uploads are rejected and not saved.
- [ ] **10.3 False-Positive Sanity Checks (Must Be Allowed):** Confirm legitimate hospitality language (`"master bedroom"`, `"cocktail bar"`, `"swimsuit"`, `"hot tub"`) and polite negative reviews (`"The floor was dirty and the stay felt overpriced"`) are **accepted** without false blocks.

---

### Suite 11: Responsive UI, Edge Cases & Polish
- [ ] **11.1 Tablet (`768×1024`) & Mobile (`390×844`) Layouts:** Spot-check `/`, `/search`, `/properties/new` (responsive 6-tab grid with no awkward horizontal tab scrolling + `Guide Me` modal), `/properties/[id]` (2-month calendar + checkout form), `/dashboard` (responsive 6-tab grid), `/messages` (mobile list ↔ thread view with Back button), and `/admin` (responsive 10-tab grid). Ensure no text overlaps, no cut-off submit buttons, and no horizontal page overflow.
- [ ] **11.2 Invalid / 404 Routes:** Visit `/this-page-does-not-exist` and confirm the 404 page renders cleanly with a working link back to the app. *(Note: If it still displays the default SolidJS starter 404 linking to `docs.solidjs.com`, log it as a P3 cosmetic bug.)*
- [ ] **11.3 Browser Refresh, Back Button & SEO Spot-Checks:**
  - Refresh on tabbed routes (`/dashboard?tab=messages`, `/dashboard?tab=integrations`, `/properties/new?tab=calendar`, `/properties/new?tab=pricing`, `/admin?tab=finance`, `/admin?tab=users`) and confirm active tabs persist cleanly without flashing errors.
  - Verify `/robots.txt` loads cleanly, `GET /api/seo/sitemap.xml` returns valid XML listing active properties, and `GET /api/seo/property/<active-property-id>` returns OpenGraph tags (`og:title`, `og:image`) and `VacationRental` JSON-LD.

---

## 4. Bug Report Template & Severity Levels

### Severity Definitions
- **P0 — Blocker:** Crash, blank white screen, login broken, payment fails with valid test card, double-booking allowed, or security/role bypass (e.g., non-admin accessing `/admin`, impersonating an admin, or Free user bypassing Plus paywall).
- **P1 — Critical:** Major workflow broken with no workaround (e.g., cannot save draft property, cannot complete Stripe Connect, cannot approve date change, cannot cancel booking).
- **P2 — Major:** Feature misbehaves or shows wrong data/calculation, but a workaround exists (e.g., filter doesn't reset, wrong badge count, CSV export mismatch, broken tab auto-jump).
- **P3 — Minor / Cosmetic:** Visual alignment, typo, mobile spacing, or minor wording issue.

### Copy-Paste Bug Report Format
```markdown
**Title:** [Short summary — e.g., "List Your Property: Pricing tab badge doesn't clear after setting AI Min Floor"]
**Severity:** P0 / P1 / P2 / P3
**Environment:** Staging URL · Browser & Version · Desktop / Tablet / Mobile (viewport px)
**Account / Role:** Free Guest / Guest Plus / Free Host / Host Plus / Admin (note if Impersonating)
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
