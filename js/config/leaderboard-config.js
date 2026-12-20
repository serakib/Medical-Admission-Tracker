/* Medical Admission Tracker API routing.
 * Public Monthly/Weekly leaderboard reads use Supabase Edge Functions.
 * Legacy account/profile/friends/write workflows remain on the existing API
 * until their migration is independently verified.
 */
window.MED_LEADERBOARD_API_URL = 'https://script.google.com/macros/s/AKfycbz6QTW_MW2cb--RJti96Wv0hQpCOQPZZ8XUpmrBN3W-Nzi1xGuIs-M0TtBmo29_he2ITg/exec';
window.MED_SUPABASE_API_URL = 'https://fdxyuutghjhnwoyntbmi.supabase.co/functions/v1/mat-api';
