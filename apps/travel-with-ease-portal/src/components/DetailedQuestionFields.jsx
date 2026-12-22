import { TextField, TextareaField, SelectField, InlineNotice } from "@faako/ui";
import Button from "./ActionButton.jsx";
import BuilderDisclosure from "./BuilderDisclosure.jsx";
import { includeStep, moveStep, removeStep, separateStep, stepsFor } from "../lib/detailedSteps.js";
import { detailedDefinitionSchema, protectedQuestionIds, detailedRouteOptions } from "../../../travel-with-ease-api/src/enquiries/questionnaires/configuration.js";

const routeLabels = Object.fromEntries(detailedRouteOptions.map(option => [option.route, option.label]));
const sentence = names => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names.at(-1);
const types = [["TEXT","Short text"],["PARAGRAPH_TEXT","Long text"],["MULTIPLE_CHOICE","Single choice"],["CHECKBOX","Multiple selection"],["DROPDOWN","Dropdown"],["DATE","Date"],["DATE_RANGE","Date range"],["NUMBER","Number"]];
const choice = type => ["MULTIPLE_CHOICE","CHECKBOX","DROPDOWN"].includes(type);
const reorder = (items, i, delta) => {
  const next = [...items];
  [next[i],next[i+delta]] = [next[i+delta],next[i]];
  return next;
};
function newId(questions) {
  let id;
  do { id = "9" + Array.from(crypto.getRandomValues(new Uint8Array(11)), value => value % 10).join(""); }
  while (questions.some(item => item.id === id));
  return id;
}
export default function DetailedQuestionFields({ definition, edit, blocked, route = "safe_general", onRouteChange }) {
  const checked = detailedDefinitionSchema.safeParse(definition);
  const field = (id, transform) => edit(body => ({ ...body, questions: body.questions.map(question => question.id === id ? transform(question) : question) }));
  const stepEdit = (id, transform) => edit(body => ({ ...body, steps: body.steps.map(step => step.id === id ? transform(step) : step) }));
  const clean = body => ({ ...body, questions: body.questions.filter(question => body.steps.some(step => step.questionIds.includes(question.id))) });
  function appendQuestion(stepId) {
    edit(body => {
      const id = newId(body.questions);
      return { ...body, questions: [...body.questions, { id,label:"New question",description:"",type:"TEXT",required:false,options:[] }], steps: body.steps.map(step => step.id === stepId ? { ...step, questionIds:[...step.questionIds,id] } : step) };
    });
  }
  function addStep() {
    edit(body => {
      const id = newId(body.questions);
      return { ...body, questions: [...body.questions, { id,label:"New question",description:"",type:"TEXT",required:false,options:[] }], steps: [...body.steps, { id: "step-"+crypto.randomUUID(),title:"New step",routes:[route],questionIds:[id] }] };
    });
  }
  const shown = stepsFor(definition, route);
  const sequence = shown.flatMap(step => step.questionIds);
  const addable = definition.steps.filter(step => !step.routes.includes(route) && detailedDefinitionSchema.safeParse(includeStep(definition, step.id, route, true)).success);
  return <div className="cms-editor-groups">
    <SelectField label="Service" value={route} onChangeValue={onRouteChange}>{detailedRouteOptions.map(option => <option key={option.route} value={option.route}>{option.label}</option>)}</SelectField>
    <TextField label="Continue button" value={definition.continueLabel} maxLength={240} required disabled={blocked} onChange={event => edit(body => ({ ...body, continueLabel:event.target.value }))}/>
    <TextField label="Submit button" value={definition.submitLabel} maxLength={240} required disabled={blocked} onChange={event => edit(body => ({ ...body, submitLabel:event.target.value }))}/>
    {!checked.success && <InlineNotice tone="warning" title="Resolve configuration issues before activation" message={checked.error.issues[0].message}/>}
    {shown.map((step,index) => {
      const others = step.routes.filter(name => name !== route).map(name => routeLabels[name]);
      return <BuilderDisclosure key={step.id} title={step.title || "Untitled step"} detail={step.questionIds.length + " questions" + (others.length ? " · shared" : "")} initiallyOpen={step.title === "New step"}>
      <fieldset className="cms-editor-group"><legend className="twe-visually-hidden">{step.title}</legend>
      {others.length > 0 && <p className="twe-step-shared">Also asked for {sentence(others)}.</p>}
      <TextField label="Step title" value={step.title} maxLength={240} required disabled={blocked} onChange={event => stepEdit(step.id,item => ({ ...item,title:event.target.value }))}/>
      <div className="editor-actions">
        <Button type="button" icon="up" disabled={blocked || index===0} onClick={()=>edit(body=>moveStep(body,step.id,route,-1))}>Move step up</Button>
        <Button type="button" icon="down" disabled={blocked || index===shown.length-1} onClick={()=>edit(body=>moveStep(body,step.id,route,1))}>Move step down</Button>
        {others.length > 0 && <Button type="button" icon="edit" disabled={blocked} onClick={()=>edit(body=>separateStep(body,step.id,route,"step-"+crypto.randomUUID()))}>Edit for this service only</Button>}
        <Button type="button" icon="close" disabled={blocked || shown.length===1 || step.questionIds.some(id=>protectedQuestionIds.includes(id))} onClick={()=>edit(body=>removeStep(body,step.id,route))}>Remove step</Button>
      </div>
      {step.questionIds.map((id,position) => {
        const question=definition.questions.find(item=>item.id===id);
        if(!question)return null;
        const locked=protectedQuestionIds.includes(id);
        const earlier=new Set(sequence.slice(0,sequence.indexOf(id)));
        const candidates=definition.questions.filter(item=>item.id!==id && choice(item.type) && (earlier.has(item.id)||item.id===question.condition?.questionId));
        const dependency=candidates.find(item=>item.id===question.condition?.questionId);
        return <BuilderDisclosure key={id} title={question.label || "Untitled question"} detail={locked ? "Core question" : question.required ? "Required" : "Optional"} initiallyOpen={question.label === "New question"}>
          <fieldset className="cms-editor-group"><legend className="twe-visually-hidden">{question.label}</legend>
          <TextField label="Question label" value={question.label} maxLength={240} required disabled={blocked} onChange={event=>field(id,item=>({...item,label:event.target.value}))}/>
          <TextareaField label="Description" value={question.description} maxLength={2000} disabled={blocked} onChange={event=>field(id,item=>({...item,description:event.target.value}))}/>
          <SelectField label="Answer type" value={question.type} disabled={blocked||locked} onChangeValue={type=>field(id,item=>({...item,type,options:choice(type)?(choice(item.type)?item.options:["Choice 1","Choice 2"]):[]}))}>{types.map(([value,label])=><option key={value} value={value}>{label}</option>)}</SelectField>
          <SelectField label="Answer requirement" value={question.required?"required":"optional"} disabled={blocked||locked} onChangeValue={value=>field(id,item=>({...item,required:value==="required"}))}><option value="optional">Optional</option><option value="required">Required</option></SelectField>
          {choice(question.type)&&<div className="cms-editor-groups">
            {question.options.map((option,i)=><div className="editor-actions" key={i}>
              <TextField label={"Choice "+(i+1)} value={option} required maxLength={240} disabled={blocked||locked} onChange={event=>field(id,item=>({...item,options:item.options.map((value,j)=>j===i?event.target.value:value)}))}/>
              {!locked&&<Button type="button" icon="close" disabled={blocked||question.options.length<=2} onClick={()=>field(id,item=>({...item,options:item.options.filter((_,j)=>j!==i)}))}>Remove choice</Button>}
            </div>)}
            {!locked&&<Button type="button" icon="plus" disabled={blocked||question.options.length>=30} onClick={()=>field(id,item=>({...item,options:[...item.options,"Choice "+(item.options.length+1)]}))}>Add choice</Button>}
          </div>}
          {!locked&&<>
            <SelectField label="Show this question" value={question.condition?.questionId||""} disabled={blocked} onChangeValue={value=>field(id,item=>{const next={...item}; if(value)next.condition={questionId:value,option:candidates.find(parent=>parent.id===value)?.options[0]||""};else delete next.condition;return next;})}>
              <option value="">Always</option>{candidates.map(item=><option key={item.id} value={item.id}>{`If “${item.label}” is`}</option>)}
            </SelectField>
            {dependency&&<SelectField label="Answer" value={question.condition.option} disabled={blocked} onChangeValue={value=>field(id,item=>({...item,condition:{...item.condition,option:value}}))}>{dependency.options.map((option,i)=><option key={i} value={option}>{option}</option>)}</SelectField>}
          </>}
          <div className="editor-actions">
            <Button type="button" icon="up" disabled={blocked||position===0} onClick={()=>stepEdit(step.id,item=>({...item,questionIds:reorder(item.questionIds,position,-1)}))}>Move question up</Button>
            <Button type="button" icon="down" disabled={blocked||position===step.questionIds.length-1} onClick={()=>stepEdit(step.id,item=>({...item,questionIds:reorder(item.questionIds,position,1)}))}>Move question down</Button>
            {!locked&&<Button type="button" icon="close" disabled={blocked||step.questionIds.length===1} onClick={()=>edit(body=>clean({...body,steps:body.steps.map(item=>item.id===step.id?{...item,questionIds:item.questionIds.filter(value=>value!==id)}:item)}))}>Remove question</Button>}
          </div>
        </fieldset></BuilderDisclosure>;
      })}
      <Button type="button" icon="plus" disabled={blocked||definition.questions.length>=100||step.questionIds.length>=50} onClick={()=>appendQuestion(step.id)}>Add question</Button>
    </fieldset></BuilderDisclosure>;
    })}
    {addable.length > 0 && <SelectField label="Add a step from another service" value="" disabled={blocked} onChangeValue={stepId=>stepId&&edit(body=>includeStep(body,stepId,route,true))}>
      <option value="">Choose a step</option>{addable.map(step=><option key={step.id} value={step.id}>{step.title} ({sentence(step.routes.map(name=>routeLabels[name]))})</option>)}
    </SelectField>}
    <Button type="button" icon="plus" disabled={blocked||definition.steps.length>=40||definition.questions.length>=100} onClick={addStep}>Add step</Button>
  </div>;
}
