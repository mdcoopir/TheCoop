import { For, Show, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import {
  Home,
  MapPin,
  DollarSign,
  Users,
  ImagePlus,
  ArrowLeft,
  CheckCircle2,
  X,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

const PROPERTY_TYPES = [
  { value: "entire_home", label: "Entire Home" },
  { value: "cabin", label: "Cabin / Retreat" },
  { value: "condo", label: "Condo / Apartment" },
  { value: "private_room", label: "Private Room" },
  { value: "villa", label: "Villa" },
] as const;

const AMENITY_OPTIONS = [
  { id: "wifi", label: "Fast Wi-Fi" },
  { id: "pool", label: "Pool" },
  { id: "hot_tub", label: "Hot Tub" },
  { id: "ev_charger", label: "EV Charger" },
  { id: "kitchen", label: "Full Kitchen" },
  { id: "free_parking", label: "Free Parking" },
  { id: "ac", label: "Air Conditioning" },
  { id: "washer_dryer", label: "Washer & Dryer" },
  { id: "pet_friendly", label: "Pet Friendly" },
  { id: "workspace", label: "Dedicated Workspace" },
] as const;

export default function NewPropertyPage() {
  const { user, loading, getIdToken } = useAuth();
  const navigate = useNavigate();

  // Basic Details
  const [title, setTitle] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [propertyType, setPropertyType] = createSignal("entire_home");

  // Location & PostGIS Coordinates
  const [addressLine1, setAddressLine1] = createSignal("");
  const [city, setCity] = createSignal("");
  const [stateProvince, setStateProvince] = createSignal("");
  const [postalCode, setPostalCode] = createSignal("");
  const [countryCode, setCountryCode] = createSignal("US");
  const [lat, setLat] = createSignal("34.8697");
  const [lng, setLng] = createSignal("-111.7610");

  // Capacity
  const [maxGuests, setMaxGuests] = createSignal(4);
  const [bedrooms, setBedrooms] = createSignal(2);
  const [beds, setBeds] = createSignal(2);
  const [bathrooms, setBathrooms] = createSignal(2);

  // Pricing (entered in USD dollars, converted to integer cents on submit)
  const [nightlyRateDollars, setNightlyRateDollars] = createSignal("185");
  const [cleaningFeeDollars, setCleaningFeeDollars] = createSignal("75");
  const [securityDepositDollars, setSecurityDepositDollars] = createSignal("250");

  // Amenities & Queued Photos
  const [selectedAmenities, setSelectedAmenities] = createSignal<string[]>(["wifi", "free_parking"]);
  const [queuedFiles, setQueuedFiles] = createSignal<File[]>([]);

  // Submission Status
  const [submitting, setSubmitting] = createSignal(false);
  const [statusStep, setStatusStep] = createSignal<string | null>(null);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);

  const toggleAmenity = (id: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    const valid = Array.from(fileList).filter((f) =>
      ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(f.type)
    );
    setQueuedFiles((prev) => [...prev, ...valid].slice(0, 10));
  };

  const removeQueuedFile = (index: number) => {
    setQueuedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const uploadSinglePhoto = async (
    token: string,
    propertyId: string,
    file: File,
    displayOrder: number
  ) => {
    const signRes = await fetch(`${import.meta.env.VITE_API_URL}/api/uploads/signed-url`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        category: "PROPERTY_PHOTO",
        contentType: file.type,
        propertyId,
      }),
    });

    if (!signRes.ok) return;
    const signData = (await signRes.json()) as { uploadUrl: string; publicUrl: string };

    const putRes = await fetch(signData.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!putRes.ok) return;

    await fetch(`${import.meta.env.VITE_API_URL}/api/uploads/property-photos`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        propertyId,
        storageUrl: signData.publicUrl,
        displayOrder,
        isCover: displayOrder === 0,
      }),
    });
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedLat = Number(lat());
    const parsedLng = Number(lng());
    if (Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      setErrorMsg("Latitude must be a valid number between -90 and 90.");
      return;
    }
    if (Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      setErrorMsg("Longitude must be a valid number between -180 and 180.");
      return;
    }

    const baseNightlyRateCents = Math.round(Number(nightlyRateDollars()) * 100);
    const cleaningFeeCents = Math.round(Number(cleaningFeeDollars() || "0") * 100);
    const securityDepositCents = Math.round(Number(securityDepositDollars() || "0") * 100);

    if (baseNightlyRateCents < 100) {
      setErrorMsg("Base nightly rate must be at least $1.00.");
      return;
    }

    setSubmitting(true);
    setStatusStep("Creating property draft...");

    try {
      const token = await getIdToken();

      const createRes = await fetch(`${import.meta.env.VITE_API_URL}/api/properties`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title().trim(),
          description: description().trim(),
          propertyType: propertyType(),
          addressLine1: addressLine1().trim(),
          city: city().trim(),
          stateProvince: stateProvince().trim(),
          postalCode: postalCode().trim(),
          countryCode: countryCode().trim().toUpperCase(),
          lat: parsedLat,
          lng: parsedLng,
          maxGuests: maxGuests(),
          bedrooms: bedrooms(),
          beds: beds(),
          bathrooms: bathrooms(),
          baseNightlyRateCents,
          cleaningFeeCents,
          securityDepositCents,
          amenities: selectedAmenities(),
        }),
      });

      const createData = await createRes.json();
      if (!createRes.ok || !createData.property?.id) {
        setErrorMsg(createData.error || "Failed to create property listing.");
        return;
      }

      const propertyId: string = createData.property.id;
      const files = queuedFiles();

      if (files.length > 0) {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          if (!file) continue;
          setStatusStep(`Uploading photo ${i + 1} of ${files.length}...`);
          await uploadSinglePhoto(token, propertyId, file, i);
        }
      }

      navigate("/dashboard");
    } catch {
      setErrorMsg("Network error while creating your property listing.");
    } finally {
      setSubmitting(false);
      setStatusStep(null);
    }
  };

  return (
    <main class="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <Title>Create New Property Listing | The Coop</Title>

      <div>
        <a href="/dashboard" class="btn btn-ghost btn-xs gap-1 mb-1">
          <ArrowLeft class="w-3.5 h-3.5" /> Back to Dashboard
        </a>
        <h1 class="text-2xl font-bold flex items-center gap-2">
          <Home class="w-6 h-6 text-primary" /> List Your Property
        </h1>
        <p class="text-sm opacity-75">
          Your property will be saved as a <strong>DRAFT</strong> first so you can review photos
          and connect Stripe payouts before publishing live.
        </p>
      </div>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-96 w-full rounded-box" />}
      >
        <Show
          when={user() && user()?.emailVerified && user()?.phoneVerified}
          fallback={
            <div class="alert alert-warning text-sm flex justify-between">
              <span>
                You must verify your email address and phone number before creating a listing.
              </span>
              <a href="/account/verify" class="btn btn-sm btn-neutral">
                Verify Account
              </a>
            </div>
          }
        >
          <form onSubmit={handleSubmit} class="space-y-6">
            <Show when={errorMsg()}>
              <div class="alert alert-error text-sm">
                <span>{errorMsg()}</span>
              </div>
            </Show>

            {/* 1. BASIC DETAILS */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <h2 class="font-bold text-base">1. Basic Details</h2>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label class="form-control sm:col-span-2">
                  <span class="label-text text-xs font-semibold mb-1">Listing Headline</span>
                  <input
                    type="text"
                    minlength={5}
                    maxlength={150}
                    placeholder="e.g. Red Rock Modern Desert Retreat with Heated Pool"
                    class="input input-bordered input-sm w-full"
                    value={title()}
                    onInput={(e) => setTitle(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Property Type</span>
                  <select
                    class="select select-bordered select-sm w-full"
                    value={propertyType()}
                    onChange={(e) => setPropertyType(e.currentTarget.value)}
                  >
                    <For each={PROPERTY_TYPES}>
                      {(pt) => <option value={pt.value}>{pt.label}</option>}
                    </For>
                  </select>
                </label>
              </div>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Description</span>
                <textarea
                  rows={4}
                  minlength={20}
                  maxlength={5000}
                  placeholder="Describe your space, neighborhood highlights, parking, and house rules..."
                  class="textarea textarea-bordered text-sm w-full"
                  value={description()}
                  onInput={(e) => setDescription(e.currentTarget.value)}
                  required
                />
              </label>
            </section>

            {/* 2. LOCATION & COORDINATES */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <h2 class="font-bold text-base flex items-center gap-2">
                <MapPin class="w-4 h-4 text-primary" /> 2. Location
              </h2>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">
                  Street Address (Hidden publicly until booking is confirmed)
                </span>
                <input
                  type="text"
                  placeholder="123 Canyon View Rd"
                  class="input input-bordered input-sm w-full"
                  value={addressLine1()}
                  onInput={(e) => setAddressLine1(e.currentTarget.value)}
                  required
                />
              </label>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">City</span>
                  <input
                    type="text"
                    placeholder="Sedona"
                    class="input input-bordered input-sm w-full"
                    value={city()}
                    onInput={(e) => setCity(e.currentTarget.value)}
                    required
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
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Postal Code</span>
                  <input
                    type="text"
                    placeholder="86336"
                    class="input input-bordered input-sm w-full"
                    value={postalCode()}
                    onInput={(e) => setPostalCode(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Country (2-Letter)</span>
                  <input
                    type="text"
                    maxlength={2}
                    placeholder="US"
                    class="input input-bordered input-sm w-full uppercase"
                    value={countryCode()}
                    onInput={(e) => setCountryCode(e.currentTarget.value)}
                    required
                  />
                </label>
              </div>

              <div class="grid grid-cols-2 gap-3 pt-1">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Latitude (for radius search)
                  </span>
                  <input
                    type="number"
                    step="any"
                    class="input input-bordered input-sm w-full font-mono"
                    value={lat()}
                    onInput={(e) => setLat(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Longitude (for radius search)
                  </span>
                  <input
                    type="number"
                    step="any"
                    class="input input-bordered input-sm w-full font-mono"
                    value={lng()}
                    onInput={(e) => setLng(e.currentTarget.value)}
                    required
                  />
                </label>
              </div>
            </section>

            {/* 3. CAPACITY & AMENITIES */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <h2 class="font-bold text-base flex items-center gap-2">
                <Users class="w-4 h-4 text-primary" /> 3. Capacity & Amenities
              </h2>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Max Guests</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    class="input input-bordered input-sm w-full"
                    value={maxGuests()}
                    onInput={(e) => setMaxGuests(Number(e.currentTarget.value))}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Bedrooms</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    class="input input-bordered input-sm w-full"
                    value={bedrooms()}
                    onInput={(e) => setBedrooms(Number(e.currentTarget.value))}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Beds</span>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    class="input input-bordered input-sm w-full"
                    value={beds()}
                    onInput={(e) => setBeds(Number(e.currentTarget.value))}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Bathrooms</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step="0.5"
                    class="input input-bordered input-sm w-full"
                    value={bathrooms()}
                    onInput={(e) => setBathrooms(Number(e.currentTarget.value))}
                    required
                  />
                </label>
              </div>

              <div class="space-y-2 pt-2">
                <span class="label-text text-xs font-semibold block">Included Amenities</span>
                <div class="flex flex-wrap gap-2">
                  <For each={AMENITY_OPTIONS}>
                    {(item) => {
                      const active = () => selectedAmenities().includes(item.id);
                      return (
                        <button
                          type="button"
                          onClick={() => toggleAmenity(item.id)}
                          class={`badge badge-md gap-1 cursor-pointer transition ${
                            active() ? "badge-primary" : "badge-outline hover:bg-base-200"
                          }`}
                        >
                          <Show when={active()}>
                            <CheckCircle2 class="w-3 h-3" />
                          </Show>
                          {item.label}
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </section>

            {/* 4. PRICING (USD) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
              <h2 class="font-bold text-base flex items-center gap-2">
                <DollarSign class="w-4 h-4 text-primary" /> 4. Nightly Rate & Fees (USD)
              </h2>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Base Nightly Rate ($)</span>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    class="input input-bordered input-sm w-full"
                    value={nightlyRateDollars()}
                    onInput={(e) => setNightlyRateDollars(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Cleaning Fee ($)</span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    class="input input-bordered input-sm w-full"
                    value={cleaningFeeDollars()}
                    onInput={(e) => setCleaningFeeDollars(e.currentTarget.value)}
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Refundable Security Deposit ($)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    class="input input-bordered input-sm w-full"
                    value={securityDepositDollars()}
                    onInput={(e) => setSecurityDepositDollars(e.currentTarget.value)}
                  />
                </label>
              </div>
            </section>

            {/* 5. INITIAL PHOTOS (DIRECT GCS UPLOAD) */}
            <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
              <div class="flex items-center justify-between">
                <div>
                  <h2 class="font-bold text-base flex items-center gap-2">
                    <ImagePlus class="w-4 h-4 text-primary" /> 5. Property Photos
                  </h2>
                  <p class="text-xs opacity-70">
                    The first photo selected will be set as your cover photo.
                  </p>
                </div>

                <label class="btn btn-outline btn-sm cursor-pointer">
                  Select Images
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    class="hidden"
                    onChange={(e) => {
                      handleFilesSelected(e.currentTarget.files);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>

              <Show when={queuedFiles().length > 0}>
                <div class="flex flex-wrap gap-2 pt-2">
                  <For each={queuedFiles()}>
                    {(file, idx) => (
                      <div class="badge badge-neutral gap-1.5 py-3">
                        <span class="text-xs max-w-[180px] truncate">
                          {idx() === 0 ? "★ " : ""}
                          {file.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeQueuedFile(idx())}
                          aria-label="Remove photo"
                        >
                          <X class="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </section>

            {/* SUBMIT BAR */}
            <div class="flex items-center justify-end gap-3 pt-2">
              <a href="/dashboard" class="btn btn-ghost btn-sm">
                Cancel
              </a>
              <button type="submit" class="btn btn-primary btn-sm" disabled={submitting()}>
                {submitting() ? statusStep() ?? "Saving..." : "Save Property Draft"}
              </button>
            </div>
          </form>
        </Show>
      </Show>
    </main>
  );
}