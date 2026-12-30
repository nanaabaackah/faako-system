import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "./Primitives";
import { TextareaField } from "./Fields";
import { Checkbox, Radio, RadioGroup } from "./ChoiceFields";
import { IconsaxIcon } from "./IconsaxIcon";

export type TravelFeedbackDisplayName = "initial" | "first_name" | "anonymous";
export type TravelFeedbackAnswer = {
  rating: number;
  review?: string | null;
  publishConsent: boolean;
  displayName: TravelFeedbackDisplayName;
  submittedAt?: string | null;
};
export type TravelFeedbackSubmission = {
  rating: number;
  review?: string;
  privateNote?: string;
  publishConsent: boolean;
  displayName: TravelFeedbackDisplayName;
  idempotencyKey: string;
};

type Props = {
  firstName?: string | null;
  /** The traveller's latest answer, when they already replied. */
  answer?: TravelFeedbackAnswer | null;
  /** Shown as "You can change your answer until …". */
  editableUntil?: string | null;
  onSubmit: (submission: TravelFeedbackSubmission) => Promise<void>;
  onWithdraw?: () => Promise<void>;
};

const ratingWords = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

// One form for the travel pack and the standalone feedback page. Only a star
// rating is required; sharing a review on the website is off until ticked.
export function TravelFeedbackForm({ firstName, answer, editableUntil, onSubmit, onWithdraw }: Props) {
  const id = useId();
  const [editing, setEditing] = useState(!answer);
  const [rating, setRating] = useState(answer?.rating ?? 0);
  const [review, setReview] = useState(answer?.review ?? "");
  const [privateNote, setPrivateNote] = useState("");
  const [consent, setConsent] = useState(Boolean(answer?.publishConsent));
  const [displayName, setDisplayName] = useState<TravelFeedbackDisplayName>(answer?.displayName ?? "initial");
  const [busy, setBusy] = useState<"" | "send" | "withdraw">("");
  const [error, setError] = useState("");
  // A retry of the same answer reuses its key, so it is never saved twice.
  const key = useRef<string | null>(null);
  const changed = () => { key.current = null; setError(""); };
  const hasReview = review.trim().length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!rating) { setError("Choose a star rating."); return; }
    if (busy) return;
    key.current ??= crypto.randomUUID();
    setBusy("send");
    setError("");
    try {
      await onSubmit({ rating, ...(hasReview ? { review: review.trim() } : {}), ...(privateNote.trim() ? { privateNote: privateNote.trim() } : {}),
        publishConsent: hasReview && consent, displayName, idempotencyKey: key.current });
      key.current = null;
      setPrivateNote("");
      setEditing(false);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Your feedback wasn’t sent. Please try again.");
    } finally { setBusy(""); }
  };

  const withdraw = async () => {
    if (!onWithdraw || busy) return;
    setBusy("withdraw");
    setError("");
    try { await onWithdraw(); setConsent(false); } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Please try again.");
    } finally { setBusy(""); }
  };

  if (!editing && answer) {
    return <div className="twe-feedback" role="status">
      <h3>Thank you{firstName ? ", " + firstName : ""}</h3>
      <p className="twe-feedback__stars" aria-label={answer.rating + " out of 5 stars"}>
        {[1, 2, 3, 4, 5].map(value => <IconsaxIcon key={value} name="Star" data-filled={value <= answer.rating ? "" : undefined}/>)}
      </p>
      {answer.review && <blockquote className="twe-feedback__quote">{answer.review}</blockquote>}
      <p>{answer.publishConsent ? "You agreed that we may share your review on our website. We’ll check it before it appears." : "Your feedback stays with our team."}</p>
      {error && <p className="twe-feedback__error" role="alert">{error}</p>}
      <div className="twe-feedback__actions">
        {editableUntil !== null && <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => { setEditing(true); setRating(answer.rating); setReview(answer.review ?? ""); setConsent(answer.publishConsent); setDisplayName(answer.displayName); }}>Change my answer</Button>}
        {answer.publishConsent && onWithdraw && <Button type="button" variant="secondary" aria-busy={busy === "withdraw"} disabled={Boolean(busy)} onClick={() => void withdraw()}>{busy === "withdraw" ? "Updating…" : "Don’t share my review"}</Button>}
      </div>
      {editableUntil && <p className="twe-feedback__hint">You can change your answer until {editableUntil}.</p>}
    </div>;
  }

  return <form className="twe-feedback" onSubmit={submit} noValidate>
    <fieldset className="twe-feedback__rating" disabled={Boolean(busy)} aria-describedby={error && !rating ? id + "-error" : undefined}>
      <legend>How was your trip?<span aria-hidden="true" className="ui-field__required"> *</span></legend>
      <div className="twe-feedback__star-row">
        {[1, 2, 3, 4, 5].map(value => <label key={value} className="twe-feedback__star" data-filled={value <= rating ? "" : undefined}>
          <input type="radio" name={id + "-rating"} value={value} checked={rating === value} required
            onChange={() => { setRating(value); changed(); }}/>
          <IconsaxIcon name="Star"/>
          <span className="twe-feedback__sr">{value} {value === 1 ? "star" : "stars"}, {ratingWords[value].toLowerCase()}</span>
        </label>)}
        <span className="twe-feedback__rating-word" aria-hidden="true">{ratingWords[rating]}</span>
      </div>
    </fieldset>
    <TextareaField label="Tell us about your trip (optional)" value={review} maxLength={3000} rows={5} disabled={Boolean(busy)}
      onChange={event => { setReview(event.target.value); changed(); }}/>
    <TextareaField label="Anything just for our team? (optional)" hint="Only Travel With Ease sees this." value={privateNote} maxLength={3000} rows={3} disabled={Boolean(busy)}
      onChange={event => { setPrivateNote(event.target.value); changed(); }}/>
    <Checkbox label="You may share my review on the Travel With Ease website" checked={hasReview && consent} disabled={!hasReview || Boolean(busy)}
      onChange={event => { setConsent(event.target.checked); changed(); }}/>
    {hasReview && consent && <RadioGroup legend="Show my name as" disabled={Boolean(busy)}>
      {([["initial", (firstName || "First name") + " and last initial"], ["first_name", firstName || "First name only"], ["anonymous", "Travel With Ease traveller"]] as const).map(([value, label]) =>
        <Radio key={value} name={id + "-name"} value={value} label={label} checked={displayName === value} onChange={() => { setDisplayName(value); changed(); }}/>)}
    </RadioGroup>}
    {error && <p id={id + "-error"} className="twe-feedback__error" role="alert">{error}</p>}
    <div className="twe-feedback__actions">
      <Button type="submit" variant="primary" aria-busy={busy === "send"} disabled={Boolean(busy)}>{busy === "send" ? "Sending…" : answer ? "Update my feedback" : "Send feedback"}</Button>
      {answer && <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => setEditing(false)}>Cancel</Button>}
    </div>
  </form>;
}
