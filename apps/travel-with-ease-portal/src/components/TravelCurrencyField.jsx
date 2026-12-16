import { SelectField } from "@faako/ui";
const codes=["GHS","USD","EUR","GBP","CAD","ZAR","AED","NGN","KES","XOF","AUD","CHF","CNY","JPY","INR","TRY","EGP","SAR","QAR","SGD","THB","TZS","UGX"];
const names=new Intl.DisplayNames(["en"],{type:"currency"});
export default function TravelCurrencyField({value,onChange,disabled=false}){
  const options=[...new Set([...codes,...(/^[A-Z]{3}$/.test(value)?[value]:[])])];
  return <SelectField label="Currency" required value={value} onChange={onChange} disabled={disabled}>{options.map(code=><option key={code} value={code}>{code} — {names.of(code)}</option>)}</SelectField>;
}
