"use client";

/**
 * Speech in and out, with the browser's own Web Speech API. Browsers without
 * speech recognition (Firefox) report `supported: false`, and the keyboard
 * stays the way in.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { setListeningFlag } from "./presence-flags";

const ERRORS = {
  "not-allowed": "The microphone is blocked. Allow it in your browser's site settings, or type instead.",
  "service-not-allowed": "This browser doesn't allow speech here. Type instead.",
  "audio-capture": "No microphone was found. Type instead.",
  network: "Speech recognition couldn't connect. Try again, or type instead.",
  "no-speech": "I didn't hear anything. Try again, or type instead.",
};

const recognizer = () =>
  typeof window === "undefined" ? undefined : window.SpeechRecognition || window.webkitSpeechRecognition;

/** `onWords(text)` while the person talks, `onDone(text)` once they pause. */
export function useVoice({ onWords, onDone }) {
  // Decided after mount, so the server and the first render agree.
  const [supported, setSupported] = useState(false);
  const [listening, setHearing] = useState(false);
  const [error, setError] = useState(null);
  const session = useRef(null);
  const handlers = useRef(null);
  handlers.current = { onWords, onDone };
  // The logo shows it too, wherever it is mounted.
  const setListening = useCallback((on) => {
    setHearing(on);
    setListeningFlag(on);
  }, []);

  useEffect(() => {
    setSupported(Boolean(recognizer()));
    return () => session.current?.abort();
  }, []);

  const start = useCallback(() => {
    const Recognizer = recognizer();
    if (!Recognizer || session.current) return;
    stopSpeaking();
    const rec = new Recognizer();
    rec.lang = navigator.language;
    rec.interimResults = true;
    let heard = "";
    rec.onresult = (e) => {
      heard = Array.from(e.results, (r) => r[0].transcript).join("").trim();
      handlers.current.onWords(heard);
    };
    // "aborted" is our own cancel.
    rec.onerror = (e) => {
      heard = "";
      if (e.error !== "aborted") setError(ERRORS[e.error] ?? "I couldn't hear that. Try again, or type instead.");
    };
    rec.onend = () => {
      session.current = null;
      setListening(false);
      if (heard) handlers.current.onDone(heard);
    };
    setError(null);
    session.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      session.current = null;
      setError(ERRORS.network);
    }
  }, [setListening]);

  /** Stop listening and use what was heard. */
  const finish = useCallback(() => session.current?.stop(), []);
  /** Stop listening and drop it. */
  const cancel = useCallback(() => session.current?.abort(), []);

  return { supported, listening, error, start, finish, cancel };
}

export function speak(text) {
  if (!text || typeof window === "undefined" || !window.speechSynthesis) return;
  stopSpeaking();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = navigator.language;
  window.speechSynthesis.speak(words);
}

export function stopSpeaking() {
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}
