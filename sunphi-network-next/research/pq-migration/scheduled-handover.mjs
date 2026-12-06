import {BoundedKeyHandover} from './bounded-key-handover.mjs';
import schedule from './public-key-handover.json' with {type:'json'};
export const handover = new BoundedKeyHandover(schedule.authority,schedule.certificate,
  schedule.enrollments,schedule.approvedAt);
