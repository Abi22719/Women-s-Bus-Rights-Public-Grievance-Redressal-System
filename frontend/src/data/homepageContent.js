export const COMPLAINT_CATEGORY_IDS = [
  'bus_passed_without_stopping',
  'driver_failed_to_stop',
  'refused_travel',
  'bus_stop_negligence',
  'other_bus_issue',
];

export const LEGACY_AND_ALL_CATEGORY_IDS = [
  ...COMPLAINT_CATEGORY_IDS,
  'free_bus_refusal',
  'seat_denial',
  'bus_skip',
  'harassment',
  'conductor_misconduct',
  'safety_lighting',
];

export const COMPLAINT_STATUS_IDS = [
  'submitted',
  'received',
  'under_review',
  'assigned',
  'investigation',
  'action_taken',
  'resolved',
  'closed',
  'rejected',
  'urgent',
];
