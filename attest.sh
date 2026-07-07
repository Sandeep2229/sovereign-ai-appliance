#!/usr/bin/env bash
#
# Zero-egress attestation script.
# Requires the operator to manually disable network access (e.g. turn off
# Wi-Fi) before running this script. The script verifies egress is actually
# blocked -- it does not just trust that you remembered to disconnect -- then
# runs a smoke test suite against the running appliance. If the appliance
# still works correctly while a real external request fails, that is
# concrete evidence of zero-egress operation, not just an assertion.

set -uo pipefail

REPORT_FILE="readiness-report.txt"
BACKEND_URL="http://localhost:8080"
TEST_FILE="/tmp/attest_test_doc.txt"

PASS_COUNT=0
FAIL_COUNT=0
RESULTS=()

log_result() {
  local check="$1"
  local status="$2"
  local detail="$3"
  RESULTS+=("$(date -u +"%Y-%m-%dT%H:%M:%SZ") | ${status} | ${check} | ${detail}")
  if [ "$status" == "PASS" ]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
  echo "[$status] $check -- $detail"
}

echo "=================================================="
echo " Sovereign AI Appliance -- Zero-Egress Attestation"
echo "=================================================="
echo ""
echo "Before continuing: disconnect this machine from the internet now"
echo "(turn off Wi-Fi, or unplug Ethernet). Localhost traffic is unaffected"
echo "and the appliance will continue to work normally."
echo ""
read -p "Press Enter once network access is disabled..."

echo ""
echo "--- Verifying egress is actually blocked ---"
if curl -s --max-time 4 https://www.google.com > /dev/null 2>&1; then
  log_result "egress_block_verified" "FAIL" "External request to google.com succeeded -- network is NOT disconnected. Aborting."
  echo ""
  echo "Network still appears to be connected. Please disconnect and re-run this script."
  exit 1
else
  log_result "egress_block_verified" "PASS" "External request to google.com failed as expected; network is disconnected"
fi

echo ""
echo "--- Running smoke suite against the appliance ---"

HEALTH_RESPONSE=$(curl -s --max-time 5 "$BACKEND_URL/api/health")
if echo "$HEALTH_RESPONSE" | grep -q '"model_loaded":true'; then
  log_result "health_check" "PASS" "$HEALTH_RESPONSE"
else
  log_result "health_check" "FAIL" "$HEALTH_RESPONSE"
fi

echo "This is a zero-egress attestation test document created at $(date)." > "$TEST_FILE"
UPLOAD_RESPONSE=$(curl -s --max-time 15 -X POST "$BACKEND_URL/api/documents" -F "file=@$TEST_FILE")
if echo "$UPLOAD_RESPONSE" | grep -q '"id"'; then
  log_result "document_upload" "PASS" "$UPLOAD_RESPONSE"
  DOC_ID=$(echo "$UPLOAD_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])" 2>/dev/null || echo "")
else
  log_result "document_upload" "FAIL" "$UPLOAD_RESPONSE"
  DOC_ID=""
fi

ASK_RESPONSE=$(curl -s --max-time 60 -N -X POST "$BACKEND_URL/api/ask" \
  -H "Content-Type: application/json" \
  -d '{"question": "What is this document about?"}')
if echo "$ASK_RESPONSE" | grep -q '"type": "final"'; then
  log_result "ask_endpoint" "PASS" "Received final response event"
else
  log_result "ask_endpoint" "FAIL" "No final response event received"
fi

if [ -n "$DOC_ID" ]; then
  DELETE_RESPONSE=$(curl -s --max-time 5 -X DELETE "$BACKEND_URL/api/documents/$DOC_ID")
  if echo "$DELETE_RESPONSE" | grep -q '"deleted":true'; then
    log_result "document_delete" "PASS" "$DELETE_RESPONSE"
  else
    log_result "document_delete" "FAIL" "$DELETE_RESPONSE"
  fi
fi

rm -f "$TEST_FILE"

echo ""
echo "--- Writing report ---"

{
  echo "SOVEREIGN AI APPLIANCE -- ZERO-EGRESS READINESS REPORT"
  echo "Generated: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  echo "Host: $(hostname)"
  echo "OS: $(sw_vers -productName 2>/dev/null || uname -s) $(sw_vers -productVersion 2>/dev/null || uname -r)"
  echo ""
  echo "Versions:"
  echo "  Ollama: $(ollama --version 2>/dev/null || echo 'not found')"
  echo "  Python: $(python3 --version 2>/dev/null)"
  echo ""
  echo "Test method: operator manually disconnected all network interfaces"
  echo "(Wi-Fi/Ethernet) prior to running this script. The script verified"
  echo "disconnection with a live external request before proceeding, then"
  echo "ran the full smoke suite against the appliance over loopback only."
  echo ""
  echo "RESULTS:"
  for r in "${RESULTS[@]}"; do
    echo "  $r"
  done
  echo ""
  echo "SUMMARY: $PASS_COUNT passed, $FAIL_COUNT failed"
  if [ "$FAIL_COUNT" -eq 0 ]; then
    echo "OVERALL: PASS -- appliance operated correctly with the host fully disconnected from the network."
  else
    echo "OVERALL: FAIL -- one or more checks failed. Review results above."
  fi
} > "$REPORT_FILE"

echo "Report written to $REPORT_FILE"
echo ""
cat "$REPORT_FILE"
echo ""
echo "You can safely reconnect to the network now."
