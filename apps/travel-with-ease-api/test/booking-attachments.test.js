import test from "node:test";
import assert from "node:assert/strict";
import {validateBookingUpload,BookingAttachments,maxBookingUploadBytes} from "../src/travel-plans/booking-attachments.js";
const input={kind:"hotel",label:"Hotel confirmation",confirmed:true,mimeType:"application/pdf"},bytes=Buffer.from("%PDF-1.4\nexample");
test("only permitted confirmed booking formats within the limit",()=>{
 assert.equal(validateBookingUpload(input,bytes).fileName,"Hotel confirmation.pdf");
 for(const invalid of [{...input,kind:"passport"},{...input,confirmed:false},{...input,mimeType:"image/png"}])assert.throws(()=>validateBookingUpload(invalid,bytes),{status:400});
 assert.throws(()=>validateBookingUpload(input,Buffer.alloc(maxBookingUploadBytes+1)),{status:400});
});
test("unconfigured inspection prevents all upload storage",async()=>{
 const service=new BookingAttachments({organisationId:"org",pool:{}},{store:{write(){throw Error("must not write")}}});
 assert.equal(service.uploadEnabled,false);
 await assert.rejects(service.upload("TP-ABCDEF123456",input,bytes,{id:"staff",role:"owner",organisationId:"org"}),{status:503});
});
