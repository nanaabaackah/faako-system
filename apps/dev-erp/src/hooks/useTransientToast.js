import { useEffect } from "react";
import { useToast } from "@faako/ui";

const EMPTY_FEEDBACK = Object.freeze({ tone: "", message: "" });

const getFeedback = (feedback, fallbackTone) => {
  if (typeof feedback === "string") {
    return { message: feedback.trim(), tone: fallbackTone };
  }
  return {
    message: typeof feedback?.message === "string" ? feedback.message.trim() : "",
    tone: feedback?.tone || fallbackTone,
  };
};

/**
 * Moves transient operation feedback into the shared toast layer without hiding
 * persistent load, validation, or integration errors unless the caller opts in.
 */
export const useTransientToast = ({
  id,
  feedback,
  setFeedback,
  fallbackTone = "success",
  consumeTones = ["success"],
}) => {
  const { pushToast } = useToast();
  const { message, tone } = getFeedback(feedback, fallbackTone);
  const consumedTones = consumeTones.join("|");

  useEffect(() => {
    if (!message || !consumedTones.split("|").includes(tone)) return;

    const isSuccess = tone === "success";
    pushToast({
      id: `${id}-${tone}`,
      tone,
      title: isSuccess ? message : tone === "error" ? "Action needed" : "Check this",
      message: isSuccess ? undefined : message,
    });
    setFeedback((current) => {
      const currentFeedback = getFeedback(current, fallbackTone);
      if (currentFeedback.message !== message || currentFeedback.tone !== tone) return current;
      return typeof current === "string" ? "" : EMPTY_FEEDBACK;
    });
  }, [consumedTones, fallbackTone, id, message, pushToast, setFeedback, tone]);
};
