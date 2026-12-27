import { getApiBaseUrl } from "~/lib/api-config";
import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import { Title } from "@solidjs/meta";
import {
  Mail,
  MessageSquare,
  Phone,
  Smartphone,
  Star,
  CheckCircle2,
  Send,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  MapPin,
  Compass,
} from "@lucide/solid";
import {
  PhoneAuthProvider,
  RecaptchaVerifier,
  linkWithPhoneNumber,
  sendEmailVerification,
  updatePhoneNumber,
  verifyBeforeUpdateEmail,
  type ConfirmationResult,
} from "firebase/auth";
import { getClientAuth } from "~/lib/firebase";
import { useAuth } from "~/lib/auth-context";
import DateInput from "~/components/forms/DateInput";
import {
  COMMUNICATION_PREFERENCE_OPTIONS,
  getPreferredCommunicationChannel,
  setPreferredCommunicationChannel,
  toggleCommunicationChannel,
  type CommunicationPreferenceChannel,
} from "~/lib/communication-preferences";
import {
  formatFullStreetAddress,
  isLookupReadyPostalCode,
  lookupPropertyAddress,
  splitStreetAndUnit,
  type AddressSuggestion,
} from "~/lib/address-lookup";
import StreetAddressAutocomplete from "~/components/forms/StreetAddressAutocomplete";
import VacationExperiencePicker from "~/components/experiences/VacationExperiencePicker";
import ChangePasswordCard from "~/components/account/ChangePasswordCard";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  MAX_VACATION_EXPERIENCES,
  fetchUserExperienceRecommendations,
  loadVacationExperiencesCatalog,
  type PublicVacationExperience,
  type RecommendedUserExperiences,
} from "~/lib/vacation-experiences";

type AccountRole = "GUEST" | "HOST" | "BOTH";
type PhoneVerification =
  | { mode: "link"; confirmation: ConfirmationResult }
  | { mode: "update"; verificationId: string };

const optionalText = (value: string) => value.trim() || null;

function calculateAgeFromBirthDate(birthDateIso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDateIso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getFullYear() - year;
  const nowMonth = now.getMonth() + 1;
  const nowDay = now.getDate();
  if (nowMonth < month || (nowMonth === month && nowDay < day)) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

function getBirthDateBounds() {
  const now = new Date();
  const maxDate = new Date(now.getFullYear() - 18, now.getMonth(), now.getDate());
  const minDate = new Date(now.getFullYear() - 120, now.getMonth(), now.getDate());
  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { min: toIso(minDate), max: toIso(maxDate) };
}

function normalizePhoneToE164(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+")) {
    const cleaned = `+${trimmed.slice(1).replace(/\D/g, "")}`;
    return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+${digits}`;
  }
  return null;
}

function mapSmsError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "auth/too-many-requests":
      return "Too many SMS verification attempts for this phone number or device. Please wait before trying again or use a different phone number. (auth/too-many-requests)";
    case "auth/credential-already-in-use":
    case "auth/account-exists-with-different-credential":
      return "This phone number is already linked to another account. Please use a different phone number or sign in to that account. (auth/credential-already-in-use)";
    case "auth/provider-already-linked":
      return "A phone number is already linked to this account. Refresh the page and try updating it again. (auth/provider-already-linked)";
    case "auth/invalid-phone-number":
      return "Please enter a valid US phone number (for example, 480-555-0199 or +14805550199). (auth/invalid-phone-number)";
    case "auth/quota-exceeded":
      return "The SMS verification quota for this project has been exceeded. Please try again later. (auth/quota-exceeded)";
    case "auth/captcha-check-failed":
    case "auth/missing-client-identifier":
      return "reCAPTCHA verification failed. Please disable any ad or script blockers for this site and try again. (auth/captcha-check-failed)";
    case "auth/unauthorized-domain":
      return "This domain is not authorized for SMS verification in Firebase Authentication. (auth/unauthorized-domain)";
    case "auth/operation-not-allowed":
      return "SMS phone verification is not enabled for this region or project. Currently only US (+1) phone numbers are enabled. (auth/operation-not-allowed)";
    case "auth/requires-recent-login":
      return "For security, please sign out and sign back in before changing your verified phone number. (auth/requires-recent-login)";
    case "auth/invalid-verification-code":
      return "That 6-digit code is incorrect. Please check the text message and try again. (auth/invalid-verification-code)";
    case "auth/code-expired":
      return "That verification code expired. Click Resend Code to get a new 6-digit SMS. (auth/code-expired)";
    default:
      return err instanceof Error
        ? err.message
        : "Failed to send SMS verification code. Please try again.";
  }
}

export default function AccountVerifyPage() {
  const { user, firebaseUser, impersonation, loading, getIdToken, refreshProfile } = useAuth();
  const isImpersonating = () => Boolean(impersonation()?.active);

  // Step 1: Email Verification State
  const [emailSending, setEmailSending] = createSignal(false);
  const [emailChecking, setEmailChecking] = createSignal(false);

  // Step 2: SMS OTP Phone Verification State
  const [phoneInput, setPhoneInput] = createSignal("");
  const [otpCode, setOtpCode] = createSignal("");
  const [phoneVerification, setPhoneVerification] = createSignal<PhoneVerification | null>(null);
  const [smsSending, setSmsSending] = createSignal(false);
  const [smsVerifying, setSmsVerifying] = createSignal(false);

  // Step 3: Profile Onboarding / Sync State
  const [firstName, setFirstName] = createSignal("");
  const [lastName, setLastName] = createSignal("");
  const [role, setRole] = createSignal<AccountRole>("GUEST");
  const [emailInput, setEmailInput] = createSignal("");
  const [emailVerifiedFor, setEmailVerifiedFor] = createSignal("");
  const [phoneVerifiedFor, setPhoneVerifiedFor] = createSignal("");
  const [addressLine1, setAddressLine1] = createSignal("");
  const [addressLine2, setAddressLine2] = createSignal("");
  const [city, setCity] = createSignal("");
  const [stateProvince, setStateProvince] = createSignal("");
  const [postalCode, setPostalCode] = createSignal("");
  const [countryCode, setCountryCode] = createSignal("");
  const [lookingUpAddress, setLookingUpAddress] = createSignal(false);
  const [addressLookupNote, setAddressLookupNote] = createSignal<string | null>(null);
  const [addressUserEdited, setAddressUserEdited] = createSignal(false);
  let lastAutoLookupKey = "";

  const handleSelectProfileAddressSuggestion = (suggestion: AddressSuggestion) => {
    const typedUnit = splitStreetAndUnit(addressLine1()).unit;
    const suggestionParts = splitStreetAndUnit(suggestion.addressLine1);
    const formattedUnit = splitStreetAndUnit(suggestion.formattedAddress).unit;
    const nextLine1 = suggestionParts.street || suggestion.addressLine1;
    const preservedUnit = typedUnit ?? suggestionParts.unit ?? formattedUnit;

    setAddressLine1(nextLine1);
    if (preservedUnit) {
      setAddressLine2(preservedUnit);
    }
    setCity(suggestion.city);
    setStateProvince(suggestion.stateProvince);
    if (suggestion.postalCode) setPostalCode(suggestion.postalCode);
    if (suggestion.countryCode) setCountryCode(suggestion.countryCode);
    lastAutoLookupKey = `${nextLine1.trim().toLowerCase()}|${(
      suggestion.postalCode || postalCode()
    )
      .trim()
      .toLowerCase()}|${(suggestion.countryCode || countryCode() || "US").trim().toUpperCase()}`;
    setAddressLookupNote(
      `Autofilled ${formatFullStreetAddress(nextLine1, preservedUnit ?? addressLine2())}, ${suggestion.city}, ${suggestion.stateProvince}.`
    );
  };

  const runProfileAddressLookup = async (force = false, signal?: AbortSignal) => {
    const zip = postalCode().trim();
    const cc = countryCode().trim().toUpperCase() || "US";
    const street = addressLine1().trim();
    if (!isLookupReadyPostalCode(zip, cc)) {
      if (force) {
        setAddressLookupNote("Enter a valid 5-digit ZIP / postal code to derive city and state.");
      }
      return;
    }

    const key = `${street.toLowerCase()}|${zip.toLowerCase()}|${cc}`;
    if (!force && key === lastAutoLookupKey) return;
    lastAutoLookupKey = key;

    setLookingUpAddress(true);
    setAddressLookupNote(null);
    try {
      const token = await getIdToken();
      const resolved = await lookupPropertyAddress({
        addressLine1: street,
        postalCode: zip,
        countryCode: cc,
        token,
        ...(signal ? { signal } : {}),
      });
      if (!resolved) {
        if (force) {
          setAddressLookupNote("Could not find a matching city/state for that ZIP code.");
        }
        return;
      }
      setCity(resolved.city);
      setStateProvince(resolved.stateProvince);
      if (!countryCode().trim() && resolved.countryCode) {
        setCountryCode(resolved.countryCode);
      }
      setAddressLookupNote(
        `Derived ${resolved.city}, ${resolved.stateProvince} from your address and ZIP.`
      );
      if (force) actionFb.markDone("address");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (force) {
        setAddressLookupNote("Address lookup failed right now. You can enter city and state manually.");
      }
    } finally {
      setLookingUpAddress(false);
    }
  };

  createEffect(
    () => ({
      street: addressLine1().trim(),
      zip: postalCode().trim(),
      cc: countryCode().trim().toUpperCase() || "US",
      edited: addressUserEdited(),
      hasFbUser: Boolean(firebaseUser()),
    }),
    ({ street, zip, cc, edited, hasFbUser }) => {
      if (typeof window === "undefined" || !hasFbUser || !edited) return;
      if (!isLookupReadyPostalCode(zip, cc)) return;
      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        void runProfileAddressLookup(false, controller.signal);
      }, street ? 350 : 250);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  );
  const [birthDateInput, setBirthDateInput] = createSignal("");
  const birthDateBounds = getBirthDateBounds();
  const [experienceCatalog, setExperienceCatalog] = createSignal<PublicVacationExperience[]>([]);
  const [recommendedExperiences, setRecommendedExperiences] =
    createSignal<RecommendedUserExperiences | null>(null);
  const [selectedExperiences, setSelectedExperiences] = createSignal<string[]>([]);
  const [hasCustomExperiences, setHasCustomExperiences] = createSignal(false);
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = createSignal(true);
  const [smsNotificationsEnabled, setSmsNotificationsEnabled] = createSignal(true);
  const [communicationPreferences, setCommunicationPreferences] = createSignal<
    CommunicationPreferenceChannel[]
  >([]);
  const [communicationPreferenceNote, setCommunicationPreferenceNote] = createSignal("");
  const [initializedProfileId, setInitializedProfileId] = createSignal<string | null>(null);

  const toggleCommunicationPreference = (channel: CommunicationPreferenceChannel) => {
    setCommunicationPreferences((prev) => toggleCommunicationChannel(prev, channel));
  };

  const makePreferredCommunicationChannel = (channel: CommunicationPreferenceChannel) => {
    setCommunicationPreferences((prev) => setPreferredCommunicationChannel(prev, channel));
  };
  const [syncing, setSyncing] = createSignal(false);
  const actionFb = createActionFeedback();

  // Shared Status Banners
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );
  const [smsFeedback, setSmsFeedback] = createSignal<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  let recaptchaContainerRef: HTMLDivElement | undefined;
  let recaptchaVerifier: RecaptchaVerifier | null = null;

  // Populate initial state from Firebase & existing PostgreSQL profile
  createEffect(
    () => ({ fb: firebaseUser(), profile: user(), imp: isImpersonating() }),
    ({ fb, profile, imp }) => {
      if (imp && profile) {
        setEmailInput(profile.email);
        if (profile.emailVerified) setEmailVerifiedFor(profile.email);
        setPhoneInput(profile.phoneNumber);
        if (profile.phoneVerified) setPhoneVerifiedFor(profile.phoneNumber);
      } else if (fb) {
        if (fb.email && !emailInput()) setEmailInput(fb.email);
        if (fb.emailVerified && fb.email) setEmailVerifiedFor(fb.email);
        if (fb.phoneNumber) {
          if (!phoneInput()) setPhoneInput(fb.phoneNumber);
          setPhoneVerifiedFor(fb.phoneNumber);
        }
      }
      if (profile) {
        const isFirstLoadForUser = initializedProfileId() !== profile.id;
        if (isFirstLoadForUser) {
          setInitializedProfileId(profile.id);
          setFirstName(profile.firstName);
          setLastName(profile.lastName);
          if (profile.role !== "ADMIN") {
            setRole(profile.role);
          } else {
            setRole("BOTH");
          }
          setAddressLine1(profile.addressLine1 ?? "");
          setAddressLine2(profile.addressLine2 ?? "");
          setCity(profile.city ?? "");
          setStateProvince(profile.stateProvince ?? "");
          setPostalCode(profile.postalCode ?? "");
          setCountryCode(profile.countryCode ?? "");
          setBirthDateInput(profile.birthDate ? profile.birthDate.slice(0, 10) : "");
          if (profile.vacationExperiences && profile.vacationExperiences.length > 0) {
            setSelectedExperiences(profile.vacationExperiences);
            setHasCustomExperiences(true);
          } else if (profile.effectiveVacationExperiences?.slugs?.length) {
            setSelectedExperiences(profile.effectiveVacationExperiences.slugs);
            setHasCustomExperiences(false);
          }
          if (profile.recommendedVacationExperiences) {
            setRecommendedExperiences(profile.recommendedVacationExperiences);
          }
          setEmailNotificationsEnabled(profile.emailNotificationsEnabled ?? true);
          setSmsNotificationsEnabled(profile.smsNotificationsEnabled ?? true);
          setCommunicationPreferences(profile.communicationPreferences ?? []);
          setCommunicationPreferenceNote(profile.communicationPreferenceNote ?? "");
        }
      }
    }
  );

  createEffect(
    () => true,
    () => {
      void loadVacationExperiencesCatalog()
        .then(setExperienceCatalog)
        .catch(() => {
          // Ignore catalog load errors
        });
    }
  );

  const calculatedAge = () => {
    const raw = birthDateInput().trim();
    if (!raw) return user()?.age ?? null;
    return calculateAgeFromBirthDate(raw);
  };

  const parsedAge = () => {
    const n = calculatedAge();
    return n !== null && n >= 18 && n <= 120 ? n : null;
  };

  createEffect(
    () => ({
      age: parsedAge(),
      city: city().trim(),
      state: stateProvince().trim(),
      postalCode: postalCode().trim(),
    }),
    ({ age, city: c, state: s, postalCode: pc }) => {
      if (typeof window === "undefined") return;
      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        void fetchUserExperienceRecommendations(
          { age, city: c, state: s, postalCode: pc },
          controller.signal
        )
          .then((rec) => {
            setRecommendedExperiences(rec);
            if (!hasCustomExperiences()) {
              setSelectedExperiences(rec.slugs);
            }
          })
          .catch(() => {
            // Ignore aborted or failed recommendation lookups
          });
      }, 250);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  );

  const handleExperienceSelectionChange = (next: string[]) => {
    setSelectedExperiences(next);
    setHasCustomExperiences(next.length > 0);
  };

  const handleUseRecommendedDefaults = () => {
    const rec = recommendedExperiences();
    setHasCustomExperiences(false);
    if (rec) {
      setSelectedExperiences(rec.slugs);
    }
  };

  onCleanup(() => {
    if (recaptchaVerifier) {
      recaptchaVerifier.clear();
      recaptchaVerifier = null;
    }
  });

  const isEmailDone = () => Boolean(emailVerifiedFor()) && emailVerifiedFor() === emailInput().trim();
  const isPhoneDone = () => {
    const verified = phoneVerifiedFor();
    if (!verified) return false;
    const normalized = normalizePhoneToE164(phoneInput()) ?? phoneInput().trim();
    return verified === normalized;
  };

  // =========================================================================
  // STEP 1 HANDLERS: EMAIL VERIFICATION
  // =========================================================================
  const handleSendEmailVerification = async () => {
    const fb = firebaseUser();
    if (!fb) return;
    const targetEmail = emailInput().trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setFeedback({ type: "error", text: "Enter a valid email address." });
      return;
    }

    setEmailSending(true);
    setFeedback(null);
    try {
      if (targetEmail === fb.email) {
        await sendEmailVerification(fb, {
          url: `${window.location.origin}/account/verify`,
        });
      } else {
        await verifyBeforeUpdateEmail(fb, targetEmail, {
          url: `${window.location.origin}/account/verify`,
        });
      }
      actionFb.markDone("emailSend");
      setFeedback({
        type: "success",
        text: `Verification link sent to ${targetEmail}. Follow the link, then refresh the status here.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to send verification email.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setEmailSending(false);
    }
  };

  const handleCheckEmailStatus = async () => {
    const fb = firebaseUser();
    if (!fb) return;

    setEmailChecking(true);
    setFeedback(null);
    try {
      await fb.reload();
      const currentFb = getClientAuth().currentUser;
      if (!currentFb) throw new Error("Your session expired. Please sign in again.");
      await currentFb.getIdToken(true);

      if (currentFb.email === emailInput().trim() && currentFb.emailVerified && currentFb.email) {
        setEmailVerifiedFor(currentFb.email);
        actionFb.markDone("emailCheck");
        if (currentFb.phoneNumber) {
          await saveProfileRecord(true);
          setFeedback({ type: "success", text: "Email verified and your profile has been updated." });
        } else {
          setFeedback({
            type: "success",
            text: "Email verified. Verify a phone number to sync your contact details.",
          });
        }
      } else {
        setFeedback({
          type: "error",
          text: "The email change is not complete yet. Follow the link sent to the address shown above, then refresh status.",
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to refresh email status.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setEmailChecking(false);
    }
  };

  // =========================================================================
  // STEP 2 HANDLERS: SMS OTP PHONE VERIFICATION
  // =========================================================================
  const resetRecaptcha = () => {
    if (recaptchaVerifier) {
      try {
        recaptchaVerifier.clear();
      } catch {
        // Ignore cleanup errors if DOM node was already removed
      }
      recaptchaVerifier = null;
    }
    if (recaptchaContainerRef) {
      recaptchaContainerRef.innerHTML = "";
    }
  };

  const createFreshRecaptcha = async (): Promise<RecaptchaVerifier> => {
    if (!recaptchaContainerRef) {
      throw new Error("reCAPTCHA container not mounted");
    }
    resetRecaptcha();

    // Always mount RecaptchaVerifier on a fresh child node so retries never reuse a consumed widget
    const mountNode = document.createElement("div");
    recaptchaContainerRef.appendChild(mountNode);

    const auth = getClientAuth();
    const verifier = new RecaptchaVerifier(auth, mountNode, {
      size: "invisible",
    });
    recaptchaVerifier = verifier;
    await verifier.render();
    return verifier;
  };

  const sendSmsCode = async () => {
    const fb = firebaseUser();
    if (!fb) return;

    const formattedPhone = normalizePhoneToE164(phoneInput());
    if (!formattedPhone) {
      const msg = "Enter a valid phone number (e.g. 480-555-0199 or +14805550199).";
      setSmsFeedback({ type: "error", text: msg });
      setFeedback({ type: "error", text: msg });
      return;
    }

    setPhoneInput(formattedPhone);
    setSmsSending(true);
    setSmsFeedback(null);
    setFeedback(null);
    try {
      const verifier = await createFreshRecaptcha();
      if (fb.phoneNumber) {
        const provider = new PhoneAuthProvider(getClientAuth());
        const verificationId = await provider.verifyPhoneNumber(formattedPhone, verifier);
        setPhoneVerification({ mode: "update", verificationId });
      } else {
        const confirmation = await linkWithPhoneNumber(fb, formattedPhone, verifier);
        setPhoneVerification({ mode: "link", confirmation });
      }
      actionFb.markDone("smsSend");
      const successMsg = `6-digit SMS verification code sent to ${formattedPhone}. Enter the code below.`;
      setSmsFeedback({ type: "success", text: successMsg });
      setFeedback({ type: "success", text: successMsg });
    } catch (err: unknown) {
      resetRecaptcha();
      const msg = mapSmsError(err);
      setSmsFeedback({ type: "error", text: msg });
      setFeedback({ type: "error", text: msg });
    } finally {
      setSmsSending(false);
    }
  };

  const handleSendSmsOtp = async (e: Event) => {
    e.preventDefault();
    await sendSmsCode();
  };

  const handleConfirmSmsOtp = async (e: Event) => {
    e.preventDefault();
    const pending = phoneVerification();
    const fb = firebaseUser();
    if (!pending || !fb) return;

    setSmsVerifying(true);
    setSmsFeedback(null);
    setFeedback(null);
    try {
      if (pending.mode === "link") {
        await pending.confirmation.confirm(otpCode().trim());
      } else {
        const credential = PhoneAuthProvider.credential(pending.verificationId, otpCode().trim());
        await updatePhoneNumber(fb, credential);
      }
      const currentFb = getClientAuth().currentUser;
      if (!currentFb) throw new Error("Your session expired. Please sign in again.");
      await currentFb.reload();
      await currentFb.getIdToken(true);
      if (currentFb.phoneNumber) {
        setPhoneInput(currentFb.phoneNumber);
        setPhoneVerifiedFor(currentFb.phoneNumber);
      }
      setPhoneVerification(null);
      setOtpCode("");
      resetRecaptcha();
      actionFb.markDone("smsConfirm");

      const hasNames = Boolean(firstName().trim() && lastName().trim());
      if (user() || hasNames) {
        await saveProfileRecord(true);
        const msg = "Phone number verified and your profile has been updated.";
        setSmsFeedback({ type: "success", text: msg });
        setFeedback({ type: "success", text: msg });
      } else {
        const msg = "Phone number verified! Fill in your first and last name below, then click Save Profile.";
        setSmsFeedback({ type: "success", text: msg });
        setFeedback({ type: "success", text: msg });
      }
    } catch (err: unknown) {
      const msg = mapSmsError(err);
      setSmsFeedback({ type: "error", text: msg });
      setFeedback({ type: "error", text: msg });
    } finally {
      setSmsVerifying(false);
    }
  };

  // =========================================================================
  // STEP 3 HANDLER: SYNC PROFILE & VERIFICATION TIMESTAMPS TO CLOUD SQL
  // =========================================================================
  const saveProfileRecord = async (syncVerifiedContacts: boolean) => {
    const token = await getIdToken(true);
    const isExistingProfile = Boolean(user());
    const shouldSync = !isImpersonating() && syncVerifiedContacts && isPhoneDone();
    const normalizedCountryCode = optionalText(countryCode());
    const endpoint = isExistingProfile && !shouldSync ? "/api/users/me" : "/api/users/sync";
    const method = isExistingProfile && !shouldSync ? "PATCH" : "POST";
    const birthDateVal = optionalText(birthDateInput());
    if (birthDateVal) {
      const checkAge = calculateAgeFromBirthDate(birthDateVal);
      if (checkAge === null || checkAge < 18 || checkAge > 120) {
        throw new Error("Please enter a valid birth date (you must be at least 18 years old).");
      }
    }
    const body = {
      firstName: firstName().trim(),
      lastName: lastName().trim(),
      role: role(),
      birthDate: birthDateVal,
      addressLine1: optionalText(addressLine1()),
      addressLine2: optionalText(addressLine2()),
      city: optionalText(city()),
      stateProvince: optionalText(stateProvince()),
      postalCode: optionalText(postalCode()),
      countryCode: normalizedCountryCode?.toUpperCase() ?? null,
      vacationExperiences: hasCustomExperiences() ? selectedExperiences() : null,
      emailNotificationsEnabled: emailNotificationsEnabled(),
      smsNotificationsEnabled: smsNotificationsEnabled(),
      communicationPreferences: communicationPreferences(),
      communicationPreferenceNote: optionalText(communicationPreferenceNote()),
    };

    const res = await fetch(`${getApiBaseUrl()}${endpoint}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to save account profile.");
    }
    await refreshProfile();
  };

  const handleSaveProfile = async (e: Event) => {
    e.preventDefault();
    setSyncing(true);
    setFeedback(null);

    try {
      await saveProfileRecord(true);
      actionFb.markDone("saveProfile");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Network error while saving your profile.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <main class="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <Title>Profile & ID Verification | Vacation Marketplace</Title>

      {/* Invisible reCAPTCHA mount node for GCP Identity Platform SMS OTP */}
      <div ref={(element) => (recaptchaContainerRef = element)} />

      <div class="space-y-1">
        <h1 class="text-2xl font-bold flex items-center gap-2">
          <ShieldCheck class="w-6 h-6 text-primary" /> Profile & ID Verification
        </h1>
        <p class="text-sm opacity-75">
          Update your name, contact information, address, and how you plan to use the site,
          and verify your email and phone number.
        </p>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-80 w-full rounded-box" />}
      >
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in required</p>
              <p class="text-sm opacity-75">
                Please log in or create an account before completing Profile & ID Verification.
              </p>
              <div>
                <a href="/login" class="btn btn-primary btn-sm">
                  Go to Login
                </a>
              </div>
            </div>
          }
        >
          <div class="space-y-5">
              <Show when={isImpersonating()}>
                <div class="alert alert-info text-xs py-2.5">
                  <span>
                    Admin impersonation active: sign-in email, SMS OTP verification, and password
                    belong to this user&apos;s Firebase account and cannot be modified while
                    impersonating. You can still view and update their profile details below.
                  </span>
                </div>
              </Show>

              <Show when={!isImpersonating()}>
              {/* ========================================================= */}
              {/* STEP 1: EMAIL VERIFICATION                                */}
              {/* ========================================================= */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2.5">
                    <div class="p-2 rounded-lg bg-primary/10 text-primary">
                      <Mail class="w-5 h-5" />
                    </div>
                    <div>
                      <h2 class="font-bold text-base">Email Address</h2>
                        <p class="text-xs opacity-70">Contact email. Changes are confirmed by email.</p>
                    </div>
                  </div>

                  <Show
                    when={isEmailDone()}
                    fallback={<span class="badge badge-warning badge-sm">Pending</span>}
                  >
                    <span class="badge badge-success badge-sm gap-1">
                      <CheckCircle2 class="w-3.5 h-3.5" /> Verified
                    </span>
                  </Show>
                </div>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Email</span>
                  <input
                    type="email"
                    class="input input-bordered input-sm w-full"
                    value={emailInput()}
                    onInput={(e) => setEmailInput(e.currentTarget.value)}
                    autocomplete="email"
                    required
                  />
                </label>

                <Show when={!isEmailDone()}>
                  <div class="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      class={`btn btn-sm gap-1.5 ${actionFb.isDone("emailSend") ? "btn-success" : "btn-primary"}`}
                      disabled={emailSending()}
                      onClick={() => void handleSendEmailVerification()}
                    >
                      <ActionLabel
                        pending={emailSending()}
                        done={actionFb.isDone("emailSend")}
                        idle="Send Verification Link"
                        pendingText="Sending..."
                        doneText="Link Sent!"
                        idleIcon={<Send class="w-3.5 h-3.5" />}
                      />
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm gap-1.5 ${actionFb.isDone("emailCheck") ? "btn-success" : "btn-outline"}`}
                      disabled={emailChecking()}
                      onClick={() => void handleCheckEmailStatus()}
                    >
                      <ActionLabel
                        pending={emailChecking()}
                        done={actionFb.isDone("emailCheck")}
                        idle="I've Followed the Link"
                        pendingText="Checking..."
                        doneText="Verified!"
                        idleIcon={<RefreshCw class="w-3.5 h-3.5" />}
                      />
                    </button>
                  </div>
                </Show>
              </section>

              {/* ========================================================= */}
              {/* PHONE VERIFICATION                                        */}
              {/* ========================================================= */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2.5">
                    <div class="p-2 rounded-lg bg-primary/10 text-primary">
                      <Smartphone class="w-5 h-5" />
                    </div>
                    <div>
                      <h2 class="font-bold text-base">Mobile Phone</h2>
                      <p class="text-xs opacity-70">
                        {isPhoneDone() ? "Contact phone verified by SMS" : "Contact phone. Changes are confirmed by SMS."}
                      </p>
                    </div>
                  </div>

                  <Show
                    when={isPhoneDone()}
                    fallback={<span class="badge badge-warning badge-sm">Pending</span>}
                  >
                    <span class="badge badge-success badge-sm gap-1">
                      <CheckCircle2 class="w-3.5 h-3.5" /> Verified
                    </span>
                  </Show>
                </div>

                <form onSubmit={handleSendSmsOtp} class="flex flex-wrap gap-2 pt-1">
                  <input
                    type="tel"
                    placeholder="480-555-0199 or +14805550199"
                    class="input input-bordered input-sm w-64"
                    value={phoneInput()}
                    onInput={(e) => {
                      setPhoneInput(e.currentTarget.value);
                      setSmsFeedback(null);
                    }}
                    disabled={smsSending()}
                    autocomplete="tel"
                    required
                  />
                  <Show when={!isPhoneDone()}>
                    <button
                      type="submit"
                      class={`btn btn-sm gap-1.5 ${actionFb.isDone("smsSend") ? "btn-success" : "btn-primary"}`}
                      disabled={smsSending()}
                    >
                      <ActionLabel
                        pending={smsSending()}
                        done={actionFb.isDone("smsSend")}
                        idle="Send SMS Code"
                        pendingText="Sending Code..."
                        doneText="Code Sent!"
                      />
                    </button>
                  </Show>
                </form>

                <p class="text-[11px] opacity-65">
                  US (+1) mobile numbers can be entered with or without dashes (e.g.{" "}
                  <code>480-555-0199</code>). Each phone number can only be linked to one account.
                </p>

                <Show when={smsFeedback()}>
                  {(msg) => (
                    <div
                      role="status"
                      class={`alert py-2 px-3 text-xs ${
                        msg().type === "success" ? "alert-success" : "alert-error"
                      }`}
                    >
                      <span>{msg().text}</span>
                    </div>
                  )}
                </Show>

                <Show when={phoneVerification()}>
                  <form
                    onSubmit={handleConfirmSmsOtp}
                    class="flex flex-wrap items-center gap-2 pt-2 border-t border-base-200"
                  >
                    <input
                      type="text"
                      inputmode="numeric"
                      maxlength={6}
                      placeholder="6-digit OTP"
                      class="input input-bordered input-sm w-36 tracking-widest font-mono"
                      value={otpCode()}
                      onInput={(e) => setOtpCode(e.currentTarget.value)}
                      required
                    />
                    <button
                      type="submit"
                      class="btn btn-success btn-sm gap-1.5"
                      disabled={smsVerifying() || otpCode().trim().length < 6}
                    >
                      <ActionLabel
                        pending={smsVerifying()}
                        done={actionFb.isDone("smsConfirm")}
                        idle="Confirm Code"
                        pendingText="Verifying..."
                        doneText="Verified!"
                      />
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm gap-1.5 ${actionFb.isDone("smsSend") ? "btn-success btn-outline" : "btn-ghost"}`}
                      disabled={smsSending() || smsVerifying()}
                      onClick={() => void sendSmsCode()}
                    >
                      <ActionLabel
                        pending={smsSending()}
                        done={actionFb.isDone("smsSend")}
                        idle="Resend Code"
                        pendingText="Resending..."
                        doneText="Code Sent!"
                      />
                    </button>
                  </form>
                </Show>
              </section>
              </Show>

              {/* ========================================================= */}
              {/* PROFILE DETAILS                                          */}
              {/* ========================================================= */}
              <form
                onSubmit={handleSaveProfile}
                class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
              >
                <div class="flex items-center gap-2.5">
                  <div class="p-2 rounded-lg bg-primary/10 text-primary">
                    <MapPin class="w-5 h-5" />
                  </div>
                  <div>
                    <h2 class="font-bold text-base">Personal Information</h2>
                    <p class="text-xs opacity-70">
                      Keep your name, birth date, address, and intended use of the site up to date.
                    </p>
                  </div>
                </div>

                <div class="rounded-box bg-primary/5 border border-primary/20 px-3.5 py-2.5 text-xs flex items-start gap-2">
                  <Compass class="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>
                    Your <strong>birth date</strong> and <strong>home address</strong> are used to
                    automatically default your recommended vacation experiences (and are kept
                    private).
                  </span>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">First Name</span>
                    <input
                      type="text"
                      class="input input-bordered input-sm w-full"
                      value={firstName()}
                      onInput={(e) => setFirstName(e.currentTarget.value)}
                      required
                    />
                  </label>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Last Name</span>
                    <input
                      type="text"
                      class="input input-bordered input-sm w-full"
                      value={lastName()}
                      onInput={(e) => setLastName(e.currentTarget.value)}
                      required
                    />
                  </label>

                  <div class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Birth Date (18+)</span>
                    <DateInput
                      size="sm"
                      ariaLabel="Birth Date (18+)"
                      min={birthDateBounds.min}
                      max={birthDateBounds.max}
                      value={birthDateInput()}
                      onChange={setBirthDateInput}
                      autocomplete="bday"
                    />
                    <Show when={birthDateInput().trim() && calculatedAge() !== null}>
                      <span
                        class={`text-[11px] mt-1 ${
                          (calculatedAge() ?? 0) < 18 || (calculatedAge() ?? 0) > 120
                            ? "text-error font-medium"
                            : "opacity-70"
                        }`}
                      >
                        {(calculatedAge() ?? 0) < 18
                          ? `Age ${calculatedAge()} — you must be at least 18 years old`
                          : `Calculated age: ${calculatedAge()}`}
                      </span>
                    </Show>
                  </div>
                </div>

                <div class="space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="text-xs font-bold uppercase tracking-wide opacity-70">
                      Home Address
                    </span>
                    <button
                      type="button"
                      class={`btn btn-xs gap-1 ${actionFb.isDone("address") ? "btn-success" : "btn-outline"}`}
                      disabled={
                        lookingUpAddress() ||
                        !isLookupReadyPostalCode(postalCode(), countryCode() || "US")
                      }
                      onClick={() => void runProfileAddressLookup(true)}
                    >
                      <ActionLabel
                        pending={lookingUpAddress()}
                        done={actionFb.isDone("address")}
                        idle="Derive City & State"
                        pendingText="Deriving..."
                        doneText="Derived!"
                        idleIcon={<MapPin class="w-3 h-3" />}
                      />
                    </button>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <label class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">ZIP / Postal code</span>
                      <input
                        type="text"
                        placeholder="86336"
                        class="input input-bordered input-sm w-full"
                        value={postalCode()}
                        onInput={(e) => {
                          setPostalCode(e.currentTarget.value);
                          setAddressUserEdited(true);
                        }}
                        autocomplete="postal-code"
                      />
                    </label>
                    <label class="form-control sm:col-span-3">
                      <span class="label-text text-xs font-semibold mb-1">
                        Address line 1 (Enter ZIP first, then start typing to autofill)
                      </span>
                      <StreetAddressAutocomplete
                        value={addressLine1()}
                        postalCode={postalCode()}
                        city={city()}
                        stateProvince={stateProvince()}
                        countryCode={countryCode() || "US"}
                        getIdToken={getIdToken}
                        enabled={Boolean(firebaseUser())}
                        placeholder="Start typing street address..."
                        autocomplete="address-line1"
                        onInput={(val) => {
                          setAddressLine1(val);
                          setAddressUserEdited(true);
                        }}
                        onSelectSuggestion={handleSelectProfileAddressSuggestion}
                      />
                    </label>
                  </div>

                  <Show when={lookingUpAddress() || addressLookupNote()}>
                    <p class="text-[11px] opacity-80 flex items-center gap-1.5" aria-live="polite">
                      <Show when={lookingUpAddress()}>
                        <span class="loading loading-spinner loading-xs text-primary" />
                        <span>Deriving city and state from your address and ZIP...</span>
                      </Show>
                      <Show when={!lookingUpAddress() && addressLookupNote()}>
                        <CheckCircle2 class="w-3.5 h-3.5 text-success shrink-0" />
                        <span>{addressLookupNote()}</span>
                      </Show>
                    </p>
                  </Show>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Address line 2 (optional)</span>
                    <input
                      type="text"
                      class="input input-bordered input-sm w-full"
                      value={addressLine2()}
                      onInput={(e) => setAddressLine2(e.currentTarget.value)}
                      autocomplete="address-line2"
                    />
                  </label>

                  <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <label class="form-control sm:col-span-2">
                      <span class="label-text text-xs font-semibold mb-1">City</span>
                      <input
                        type="text"
                        placeholder="Auto-filled from ZIP"
                        class="input input-bordered input-sm w-full"
                        value={city()}
                        onInput={(e) => setCity(e.currentTarget.value)}
                        autocomplete="address-level2"
                      />
                    </label>
                    <label class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">State / Province</span>
                      <input
                        type="text"
                        placeholder="AZ"
                        class="input input-bordered input-sm w-full"
                        value={stateProvince()}
                        onInput={(e) => setStateProvince(e.currentTarget.value)}
                        autocomplete="address-level1"
                      />
                    </label>
                    <label class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">Country code</span>
                      <input
                        type="text"
                        maxlength={2}
                        pattern="[A-Za-z]{2}"
                        placeholder="US"
                        class="input input-bordered input-sm w-full uppercase"
                        value={countryCode()}
                        onInput={(e) => {
                          setCountryCode(e.currentTarget.value.toUpperCase());
                          setAddressUserEdited(true);
                        }}
                        autocomplete="country"
                        title="Enter a two-letter country code."
                      />
                    </label>
                  </div>
                </div>

                {/* Guest Communication Preferences */}
                <div class="pt-4 border-t border-base-200 space-y-3">
                  <div>
                    <h3 class="font-bold text-sm">Communication Preferences</h3>
                    <p class="text-xs opacity-70 mt-0.5">
                      Select all ways you&apos;re comfortable having hosts reach you, and choose
                      one as your <strong>Preferred</strong> option. Hosts will see your
                      preferences when messaging you, though they aren&apos;t restricted from using
                      other channels if needed.
                    </p>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {COMMUNICATION_PREFERENCE_OPTIONS.map((opt) => {
                      const active = () => communicationPreferences().includes(opt.id);
                      const isPreferred = () =>
                        getPreferredCommunicationChannel(communicationPreferences()) === opt.id;
                      const Icon =
                        opt.id === "IN_APP_CHAT"
                          ? MessageSquare
                          : opt.id === "TEXT_SMS"
                            ? Smartphone
                            : opt.id === "EMAIL"
                              ? Mail
                              : Phone;
                      return (
                        <div
                          class={`rounded-box border p-2.5 flex items-start gap-2.5 transition ${
                            isPreferred()
                              ? "border-primary bg-primary/10 ring-1 ring-primary/35"
                              : active()
                                ? "border-primary/50 bg-primary/5"
                                : "border-base-300 bg-base-100 hover:border-primary/40"
                          }`}
                        >
                          <label class="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              class="checkbox checkbox-primary checkbox-xs mt-1 shrink-0"
                              checked={active()}
                              onChange={() => toggleCommunicationPreference(opt.id)}
                            />
                            <div
                              class={`p-1.5 rounded-lg shrink-0 ${
                                active()
                                  ? "bg-primary text-primary-content"
                                  : "bg-base-200 opacity-75"
                              }`}
                            >
                              <Icon class="w-4 h-4" />
                            </div>
                            <div class="min-w-0 flex-1">
                              <div class="text-xs font-bold flex flex-wrap items-center gap-1.5">
                                <span>{opt.label}</span>
                                <Show when={isPreferred()}>
                                  <span class="badge badge-primary badge-xs gap-0.5">
                                    <Star class="w-2.5 h-2.5 fill-current" /> Preferred
                                  </span>
                                </Show>
                              </div>
                              <div class="text-[11px] opacity-70 mt-0.5">{opt.description}</div>
                            </div>
                          </label>

                          <Show when={active() && !isPreferred()}>
                            <button
                              type="button"
                              class="btn btn-ghost btn-xs text-[10px] text-primary shrink-0 px-1.5"
                              onClick={() => makePreferredCommunicationChannel(opt.id)}
                            >
                              Make Preferred
                            </button>
                          </Show>
                        </div>
                      );
                    })}
                  </div>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">
                      Optional Contact Note (shown to hosts)
                    </span>
                    <input
                      type="text"
                      maxlength={200}
                      placeholder='e.g. "Text for quick questions; call for urgent check-in issues"'
                      class="input input-bordered input-sm w-full"
                      value={communicationPreferenceNote()}
                      onInput={(e) => setCommunicationPreferenceNote(e.currentTarget.value)}
                    />
                  </label>

                  <div class="flex flex-wrap gap-5 pt-1 text-xs opacity-85">
                    <label class="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-primary checkbox-xs"
                        checked={emailNotificationsEnabled()}
                        onChange={(e) => setEmailNotificationsEnabled(e.currentTarget.checked)}
                      />
                      <span>Allow Email notifications for host messages</span>
                    </label>
                    <label class="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-primary checkbox-xs"
                        checked={smsNotificationsEnabled()}
                        onChange={(e) => setSmsNotificationsEnabled(e.currentTarget.checked)}
                      />
                      <span>Allow Text (SMS) notifications for host messages</span>
                    </label>
                  </div>
                </div>

                <Show
                  when={user()?.role !== "ADMIN"}
                  fallback={
                    <div class="form-control">
                      <span class="label-text text-xs font-semibold mb-1">
                        How do you plan to use Vacation Marketplace?
                      </span>
                      <div class="rounded-field border border-base-300 bg-base-200/50 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span class="font-semibold">
                          Platform Administrator (Book Stays, Host Properties &amp; Admin Access)
                        </span>
                        <span class="badge badge-neutral badge-xs">ADMIN</span>
                      </div>
                      <span class="text-[11px] opacity-70 mt-1">
                        Admin accounts automatically include full Guest, Host, and Admin access and
                        cannot be downgraded from this menu.
                      </span>
                    </div>
                  }
                >
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">
                      How do you plan to use Vacation Marketplace?
                    </span>
                    <select
                      class="select select-bordered select-sm w-full"
                      value={role()}
                      onChange={(e) => setRole(e.currentTarget.value as AccountRole)}
                    >
                      <option value="GUEST">Book Stays (Guest)</option>
                      <option value="HOST">List & Manage Rentals (Host)</option>
                      <option value="BOTH">Book Stays & Host Properties</option>
                    </select>
                  </label>
                </Show>

                {/* TOP 7 VACATION EXPERIENCES */}
                <div class="pt-4 border-t border-base-200 space-y-3">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="flex items-start gap-2.5">
                      <div class="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                        <Compass class="w-5 h-5" />
                      </div>
                      <div>
                        <h3 class="font-bold text-base">
                          Your Top {MAX_VACATION_EXPERIENCES} Vacation Experiences
                        </h3>
                        <p class="text-xs opacity-70">
                          These {MAX_VACATION_EXPERIENCES} experiences appear in your scrolling
                          carousel on the Search page. By default, we personalize them from your
                          age and home address.
                        </p>
                      </div>
                    </div>
                    <Show when={hasCustomExperiences()}>
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs"
                        onClick={handleUseRecommendedDefaults}
                      >
                        Reset to Birth Date &amp; Address Defaults
                      </button>
                    </Show>
                  </div>

                  <Show when={recommendedExperiences()}>
                    {(rec) => (
                      <p class="text-xs text-primary font-medium">
                        {hasCustomExperiences()
                          ? `Custom selection active (${selectedExperiences().length}/${MAX_VACATION_EXPERIENCES}).`
                          : `Auto-defaulted: ${rec().summary}.`}
                      </p>
                    )}
                  </Show>

                  <Show
                    when={experienceCatalog().length > 0}
                    fallback={<div class="skeleton h-32 w-full rounded-box" />}
                  >
                    <VacationExperiencePicker
                      catalog={experienceCatalog()}
                      selected={selectedExperiences()}
                      onChange={handleExperienceSelectionChange}
                      maxSelections={MAX_VACATION_EXPERIENCES}
                      suggestions={
                        recommendedExperiences()?.experiences.map((e) => ({
                          slug: e.slug,
                          reason: recommendedExperiences()?.summary,
                        })) ?? []
                      }
                      suggestionsHeading={
                        recommendedExperiences()?.summary ??
                        "Recommended for Your Birth Date & Home Address"
                      }
                      applySuggestionsLabel="Use Birth Date & Address Defaults"
                      onApplySuggestions={handleUseRecommendedDefaults}
                      compact
                    />
                  </Show>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="submit"
                    class={`btn btn-sm gap-1.5 ${actionFb.isDone("saveProfile") ? "btn-success" : "btn-primary"}`}
                    disabled={syncing() || (!user() && (!isEmailDone() || !isPhoneDone()))}
                  >
                    <ActionLabel
                      pending={syncing()}
                      done={actionFb.isDone("saveProfile")}
                      idle="Save Profile"
                      pendingText="Saving..."
                      doneText="Saved!"
                    />
                  </button>

                  <Show when={user() && isEmailDone() && isPhoneDone()}>
                    <a
                      href={user()?.role === "ADMIN" || role() !== "GUEST" ? "/dashboard" : "/search"}
                      class="btn btn-ghost btn-sm gap-1 text-primary"
                    >
                      Continue to{" "}
                      {user()?.role === "ADMIN" || role() !== "GUEST" ? "Dashboard" : "Search"}{" "}
                      <ArrowRight class="w-4 h-4" />
                    </a>
                  </Show>
                </div>
              </form>

              <Show when={!isImpersonating()}>
                <ChangePasswordCard firebaseUser={firebaseUser()} />
              </Show>
          </div>
        </Show>
      </Show>
    </main>
  );
}