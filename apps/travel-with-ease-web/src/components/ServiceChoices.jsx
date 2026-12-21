import { useEffect, useId } from "react";
import { Radio } from "@faako/ui";
import { moneySegments, refreshDisplayCurrency } from "../lib/currency-display.js";
import { HELP_CHOICE } from "../lib/service-choice.js";

function Money({ text }) {
  return moneySegments(text).map((segment, index) => segment.minor
    ? <span key={index} className="twe-money" data-twe-money={segment.minor} data-ghs-label={segment.displayText}><span data-money-value>{segment.displayText}</span><small data-money-original hidden> ({segment.displayText})</small></span>
    : <span key={index}>{segment.text}</span>);
}

export default function ServiceChoices({ choices, value, onChange, error }) {
  const id = useId();
  // This step mounts after the footer has applied the visitor's currency.
  useEffect(() => refreshDisplayCurrency(document), [choices]);
  return <div className="question-field" role="radiogroup" aria-labelledby="enquiry-step-heading" aria-required="true" aria-describedby={error ? `${id}-error` : undefined}>
    <div className="question-options">
      {[...choices, { id: HELP_CHOICE, title: "Help me choose", fee: "", text: "" }].map((item, index) => {
        const key = `${id}-${item.id}`;
        return <Radio key={item.id} id={index === 0 ? "question-service" : key} name="enquiry-service" value={item.id}
          checked={value === item.id} onChange={() => onChange(item.id)} aria-invalid={Boolean(error)}
          aria-labelledby={`${key}-name`} aria-describedby={item.text ? `${key}-text` : undefined}
          label={<span className="service-choice">
            <span id={`${key}-name`} className="service-choice__name"><span>{item.title}</span>{item.fee && <> <span className="service-choice__fee"><Money text={item.fee}/></span></>}</span>
            {item.text && <span id={`${key}-text`} className="service-choice__text"><Money text={item.text}/></span>}
          </span>}/>;
      })}
    </div>
    {error && <p id={`${id}-error`} className="question-error" role="alert">{error}</p>}
  </div>;
}
