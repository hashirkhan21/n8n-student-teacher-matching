/**
 * Google Forms -> n8n: sends each new teacher sign-up to the n8n webhook.
 *
 * Setup (once):
 * 1. Open the teacher Google Form > three-dot menu > Apps Script, paste this file.
 * 2. Project Settings > Script properties: add
 *      N8N_URL     = https://YOUR-N8N/webhook/teacher-signup
 *      N8N_SECRET  = the same value as the "Matching webhook secret" credential in n8n
 * 3. Triggers > Add trigger: function onTeacherSignup, event source "From form", event type "On form submit".
 * The secret lives in Script properties, not in this code, so the code can be shared safely.
 */
function onTeacherSignup(e) {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('N8N_URL');
  var secret = props.getProperty('N8N_SECRET');
  if (!url || !secret) throw new Error('Set N8N_URL and N8N_SECRET in Script properties');

  var answers = {};
  e.response.getItemResponses().forEach(function (item) {
    var value = item.getResponse();
    answers[item.getItem().getTitle()] = Array.isArray(value) ? value : [String(value)];
  });
  var payload = {
    response_id: e.response.getId(),
    submitted_at: e.response.getTimestamp().toISOString(),
    answers: answers,
  };

  // n8n answers 200 even for a rejected entry (the reason goes to Needs review),
  // so only network errors and 5xx are retried here.
  for (var attempt = 1; attempt <= 3; attempt++) {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-Webhook-Secret': secret },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
    var code = res.getResponseCode();
    if (code < 500) {
      if (code !== 200) console.error('n8n refused the sign-up: ' + code + ' ' + res.getContentText());
      return;
    }
    Utilities.sleep(2000 * attempt);
  }
  throw new Error('n8n did not answer after 3 tries; the answer is still in the Form responses');
}
