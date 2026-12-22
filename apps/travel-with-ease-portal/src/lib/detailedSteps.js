// Step changes for one service of the detailed questionnaire. Steps can be
// shared by several services; questions are referenced, never copied.
const keepUsed = body => ({ ...body, questions: body.questions.filter(question => body.steps.some(step => step.questionIds.includes(question.id))) });

export const stepsFor = (definition, route) => definition.steps.filter(step => step.routes.includes(route));

export function includeStep(body, stepId, route, include) {
  return { ...body, steps: body.steps.map(step => step.id !== stepId ? step
    : { ...step, routes: include ? [...new Set([...step.routes, route])] : step.routes.filter(name => name !== route) }) };
}

// Swap with the neighbouring step of the same service.
export function moveStep(body, stepId, route, delta) {
  const visible = stepsFor(body, route);
  const neighbour = visible[visible.findIndex(step => step.id === stepId) + delta];
  if (!neighbour) return body;
  const steps = [...body.steps];
  const from = steps.findIndex(step => step.id === stepId), to = steps.findIndex(step => step.id === neighbour.id);
  [steps[from], steps[to]] = [steps[to], steps[from]];
  return { ...body, steps };
}

// A shared step leaves only this service; a step used nowhere else goes,
// with any question no other step asks.
export function removeStep(body, stepId, route) {
  const step = body.steps.find(item => item.id === stepId);
  if (!step) return body;
  return keepUsed(step.routes.length > 1 ? includeStep(body, stepId, route, false)
    : { ...body, steps: body.steps.filter(item => item.id !== stepId) });
}

// This service gets its own copy of the step in the same place, so its
// questions can be added, removed or reordered without changing the others.
export function separateStep(body, stepId, route, newStepId) {
  const step = body.steps.find(item => item.id === stepId);
  if (!step || step.routes.length < 2 || !step.routes.includes(route)) return body;
  const steps = includeStep(body, stepId, route, false).steps;
  steps.splice(steps.findIndex(item => item.id === stepId) + 1, 0, { ...step, id: newStepId, routes: [route], questionIds: [...step.questionIds] });
  return { ...body, steps };
}
