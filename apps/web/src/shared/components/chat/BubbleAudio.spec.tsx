import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { BubbleAudio } from "./BubbleAudio";

const audioOf = () => document.querySelector("audio") as HTMLAudioElement;

const setTime = (element: HTMLAudioElement, seconds: number) =>
  Object.defineProperty(element, "currentTime", {
    configurable: true,
    writable: true,
    value: seconds,
  });

/** `play` and `pause` that tell the element, as a browser does; `paused`
 *  lists the elements paused. */
const mockPlayback = () => {
  const paused: HTMLMediaElement[] = [];
  const play = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockImplementation(function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    });
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(function (this: HTMLMediaElement) {
      paused.push(this);
      this.dispatchEvent(new Event("pause"));
    });
  return { play, pause, paused };
};

describe("BubbleAudio", () => {
  // The bubbles are unmounted after each test (Testing Library), which also
  // forgets the audio that was playing.
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("plays and pauses, and says which", async () => {
    renderWithProviders(
      <BubbleAudio
        media={{ seconds: 17, voice: true }}
        src="/api/media/1"
        isVoice
      />,
    );
    const { play, pause } = mockPlayback();

    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    );
    expect(play).toHaveBeenCalledOnce();
    await userEvent.click(
      screen.getByRole("button", { name: "Pausar mensagem de voz" }),
    );
    expect(pause).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    ).toBeInTheDocument();
  });

  it("plays one audio at a time on the page", async () => {
    const { pause, paused } = mockPlayback();
    renderWithProviders(
      <>
        <BubbleAudio src="/api/media/1" isVoice />
        <BubbleAudio src="/api/media/2" isVoice={false} />
      </>,
    );
    const [voice] = document.querySelectorAll("audio");

    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir áudio" }),
    );

    expect(pause).toHaveBeenCalledOnce();
    expect(paused).toEqual([voice]);
    expect(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Pausar áudio" }),
    ).toBeInTheDocument();
  });

  it("forgets an audio whose line left the page", async () => {
    const { pause } = mockPlayback();
    const first = renderWithProviders(
      <BubbleAudio src="/api/media/1" isVoice />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    );
    first.unmount();

    renderWithProviders(<BubbleAudio src="/api/media/2" isVoice={false} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir áudio" }),
    );
    // Nothing left to pause: the one that was playing is gone.
    expect(pause).not.toHaveBeenCalled();
  });

  it("shows the length at rest, the position while it plays, and moves with the slider", () => {
    renderWithProviders(
      <BubbleAudio
        media={{ seconds: 17 }}
        src="/api/media/1"
        isVoice={false}
      />,
    );
    const time = () => document.querySelector('[data-cy="audio-time"]');
    expect(time()).toHaveTextContent("0:17");

    const element = audioOf();
    setTime(element, 5);
    fireEvent.timeUpdate(element);
    expect(time()).toHaveTextContent("0:05");

    const slider = screen.getByRole("slider", { name: "Posição no áudio" });
    expect(slider).toHaveAttribute("aria-valuetext", "0:05 de 0:17");
    fireEvent.change(slider, { target: { value: "12" } });
    expect(element.currentTime).toBe(12);
    expect(time()).toHaveTextContent("0:12");
  });

  it("learns the length from the file when the channel did not tell it", () => {
    renderWithProviders(<BubbleAudio src="/api/media/1" isVoice={false} />);
    const slider = screen.getByRole("slider", { name: "Posição no áudio" });
    expect(slider).toBeDisabled();

    const element = audioOf();
    Object.defineProperty(element, "duration", { value: 63 });
    fireEvent.loadedMetadata(element);

    expect(slider).toBeEnabled();
    expect(screen.getByText("1:03")).toBeInTheDocument();
  });

  it("says when the channel no longer has it", () => {
    renderWithProviders(
      <BubbleAudio
        media={{ seconds: 9 }}
        src="/api/media/1"
        status="unavailable"
        isVoice
      />,
    );

    expect(screen.getByText("Mídia indisponível")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    ).toBeDisabled();
    expect(document.querySelector("audio")).toBeNull();
  });

  it("offers to try again a file that did not load", async () => {
    renderWithProviders(
      <BubbleAudio src="/api/media/1" status="stored" isVoice={false} />,
    );

    fireEvent.error(audioOf());
    expect(screen.getByText("Não foi possível carregar")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Tentar novamente" }),
    );
    expect(audioOf()).toHaveAttribute("src", "/api/media/1");
    expect(
      screen.getByRole("button", { name: "Reproduzir áudio" }),
    ).toBeEnabled();
  });
});
