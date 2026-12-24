import mongoose from 'mongoose';

const AttendanceSchema = new mongoose.Schema({
  user_id:           { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date:              { type: String, required: true },
  check_in_time:     { type: String, default: null },
  check_out_time:    { type: String, default: null },
  check_in_lat:      { type: Number, default: null },
  check_in_lng:      { type: Number, default: null },
  status:            { type: String, enum: ['present', 'late', 'absent', 'half_day'], default: 'present' },
  /** clock = real punch · sheet = inferred from Targets work · auto = system absent */
  source:            { type: String, enum: ['clock', 'sheet', 'auto', 'override'], default: 'clock' },
  location_verified: { type: Boolean, default: false },
  work_hours:        { type: Number, default: 0 },
  /** Official company visit presence state (attendance timer continues ticking) */
  visit_status:      { type: String, enum: ['in_office', 'company_visit'], default: 'in_office' },
  company_visit_out_time: { type: String, default: null },
  company_visit_in_time:  { type: String, default: null },
  visit_logs: [
    {
      action:   { type: String, enum: ['company_visit', 'back_to_office'], required: true },
      time:     { type: String, required: true },
      remarks:  { type: String, default: '' },
      at:       { type: Date, default: Date.now },
    }
  ],
  /** HR Permissions on date: Early Logout, 40% performance clause waivers & absent mark notes */
  early_logout_allowed: { type: Boolean, default: false },
  early_logout_reason:  { type: String, default: '' },
  clause40_waived:      { type: Boolean, default: false },
  clause40_reason:      { type: String, default: '' },
  note:                 { type: String, default: '' },
  /** Wall-clock timezone for check_in/out strings — Asia/Kolkata once set (legacy rows lack this) */
  time_zone:         { type: String, default: null },
}, { timestamps: true });

AttendanceSchema.index({ user_id: 1, date: 1 }, { unique: true });
AttendanceSchema.index({ date: -1 });

export default mongoose.models.Attendance || mongoose.model('Attendance', AttendanceSchema);
