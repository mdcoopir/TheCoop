import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import SeasonalPhotosManager from "./SeasonalPhotosManager";

const PHOTOS = [
  {
    id: "photo-1",
    storageUrl: "https://cdn.example.com/default.jpg",
    caption: "Front porch",
    displayOrder: 0,
    isCover: true,
  },
  {
    id: "photo-2",
    storageUrl: "https://cdn.example.com/snow.jpg",
    caption: "Snowy cabin",
    displayOrder: 1,
    isCover: false,
  },
  {
    id: "photo-3",
    storageUrl: "https://cdn.example.com/fireplace.jpg",
    caption: "Fireplace",
    displayOrder: 2,
    isCover: false,
  },
];

describe("SeasonalPhotosManager", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("lets a host define a custom season, pick a different hero photo, reorder photos, and save", async () => {
    const onSeasonsChange = vi.fn();
    let capturedPayload: any = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedPayload = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          season: {
            id: "season-winter",
            ...capturedPayload,
            displayOrder: 0,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    });

    render(() => (
      <SeasonalPhotosManager
        propertyId="prop-1"
        photos={PHOTOS}
        seasons={[]}
        getIdToken={async () => "fake-token"}
        onSeasonsChange={onSeasonsChange}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: /Add Season/i }));
    flush();

    // Apply Winter preset (Dec 1 – Feb 28)
    fireEvent.click(screen.getByRole("button", { name: /^Winter$/i }));
    flush();

    // Promote photo-2 ("Snowy cabin") to Hero (#1)
    const setHeroButtons = screen.getAllByRole("button", { name: /Set Hero/i });
    fireEvent.click(setHeroButtons[0]!);
    flush();

    // Move photo #3 ("Fireplace") earlier so order becomes photo-2, photo-3, photo-1
    fireEvent.click(screen.getByRole("button", { name: /Move photo 3 earlier/i }));
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Save Season/i }));
    flush();

    await waitFor(() => {
      expect(onSeasonsChange).toHaveBeenCalledTimes(1);
    });

    expect(capturedPayload).toEqual({
      name: "Winter",
      startMonth: 12,
      startDay: 1,
      endMonth: 2,
      endDay: 28,
      heroPhotoId: "photo-2",
      photoOrder: ["photo-2", "photo-3", "photo-1"],
    });
  });

  it("supports draft mode on List Your Property without network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onSeasonsChange = vi.fn();

    render(() => (
      <SeasonalPhotosManager
        photos={PHOTOS}
        seasons={[]}
        onSeasonsChange={onSeasonsChange}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: /Add Season/i }));
    flush();

    fireEvent.click(screen.getByRole("button", { name: /^Summer$/i }));
    flush();

    const setHeroButtons = screen.getAllByRole("button", { name: /Set Hero/i });
    fireEvent.click(setHeroButtons[1]!); // promote photo-3 to Hero
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Save Season/i }));
    flush();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSeasonsChange).toHaveBeenCalledTimes(1);
    expect(onSeasonsChange).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "Summer",
        startMonth: 6,
        startDay: 1,
        endMonth: 8,
        endDay: 31,
        heroPhotoId: "photo-3",
        photoOrder: ["photo-3", "photo-1", "photo-2"],
      }),
    ]);
  });
});
