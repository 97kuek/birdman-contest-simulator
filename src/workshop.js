import { gliderPlans, sharedGlider } from './application/glider-plans.js';
import { trainerModel } from './rendering/trainer-model.js';
import { createTransport } from './rendering/transport.js';
import { hangarView } from './rendering/trainer-view.js';
import { trainerDesign } from './domain/trainer.js';
import { aircraftProfile } from './domain/aircraft-profiles.js';
import { createDesigner } from './presentation/designer.js';

export function setupWorkshop(syncPause,facility,crewModel,host) {
  const surface = document.createElement('div');
  surface.id = 'hangar-orbit';
  host.append(surface);
  const hangar = hangarView(surface);
  const transport = createTransport(facility,crewModel);
  const settings = document.getElementById('flight-settings');
  const key = 'custom.glider.v1';
  let saved, build, fly;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* optional persistence */ }
  let design = trainerDesign(saved);
  // Preserve the loaded CG of a local draft created with the old trim control.
  if (Number.isFinite(saved?.balance) && saved.seat == null) {
    const mass = aircraftProfile('custom',design).mass;
    const trim = Math.max(-16,Math.min(16,saved.balance));
    design = trainerDesign({ ...design, seat:trim*mass/design.pilot });
  }
  const shared = sharedGlider(location.hash);
  const plans = gliderPlans(()=>localStorage);
  const editor = createDesigner(hangar.designer, () => design, async draft => {
    await fly(draft);
    design = draft;
    try { localStorage.setItem(key, JSON.stringify(design)); } catch { /* keep in memory */ }
  }, syncPause, plans);
  return {
    transport,
    hasSharedDesign:!!shared,
    openSharedDesign() { if (shared) editor.openDraft(shared); },
    record(summary) { plans.record(design,summary); },
    invalidate:hangar.invalidate,
    draw(current,render) {
      hangar.draw(current,editor.open,{
        input:editor.input,rect:(editor.open?editor.panel:settings).getBoundingClientRect(),
      },render);
    },
    get design() { return design; },
    get open() { return editor.open; },
    aircraft(values) { return (build ??= trainerModel())(aircraftProfile('custom',values)); },
    show: editor.show,
    onFly(callback) { fly = callback; },
  };
}
