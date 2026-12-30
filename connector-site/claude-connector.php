<?php
declare(strict_types=1);

// The address of the booking connector for Claude: https://alex-repair.com/claude
// Passes each request on to the CRM server, which holds the tools, the rules and the calendar. Nothing is stored or logged here.
const CONNECTOR_SERVER = 'https://alex-crm-api.alexeasyrepair.workers.dev/mcp/claude';
const CONNECTOR_GUIDE = 'https://www.aleksappliancerepair.com/booking-claude.html';
const MAX_BODY_BYTES = 32768;

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');

function connector_error(int $status, string $message): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode(['jsonrpc' => '2.0', 'id' => null, 'error' => ['code' => -32000, 'message' => $message]]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'GET' && str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'text/html')) {
    // A person opened the address in a browser.
    header('Location: ' . CONNECTOR_GUIDE, true, 302);
    exit;
}
if ($method !== 'POST' && $method !== 'OPTIONS') {
    header('Allow: POST, OPTIONS');
    connector_error(405, 'Only POST is supported here.');
}
$body = $method === 'POST' ? (string)file_get_contents('php://input', false, null, 0, MAX_BODY_BYTES + 1) : '';
if (strlen($body) > MAX_BODY_BYTES) {
    connector_error(413, 'The request is too large.');
}

$headers = ['Expect:'];
foreach (['CONTENT_TYPE' => 'Content-Type', 'HTTP_ACCEPT' => 'Accept', 'HTTP_ORIGIN' => 'Origin', 'HTTP_MCP_PROTOCOL_VERSION' => 'MCP-Protocol-Version'] as $key => $name) {
    $value = trim(str_replace(["\r", "\n"], '', (string)($_SERVER[$key] ?? '')));
    // A page of this site is no stranger; the CRM server judges every other origin itself.
    if ($value !== '' && !($name === 'Origin' && $value === 'https://alex-repair.com')) {
        $headers[] = "$name: $value";
    }
}

$answer = [];
$request = curl_init(CONNECTOR_SERVER);
curl_setopt_array($request, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 25,
    CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$answer): int {
        if (preg_match('/^(content-type|access-control-[a-z-]+|vary):\s*(.+?)\s*$/i', $line, $match)) {
            $answer[] = "$match[1]: $match[2]";
        }
        return strlen($line);
    },
]);
if ($method === 'POST') {
    curl_setopt($request, CURLOPT_POSTFIELDS, $body);
}
$result = curl_exec($request);
$status = (int)curl_getinfo($request, CURLINFO_RESPONSE_CODE);
if ($result === false || $status === 0) {
    connector_error(502, 'The booking system did not answer. Try again in a minute or call Alex Appliance Repair at (463) 248-8429.');
}
http_response_code($status);
foreach ($answer as $line) {
    header($line);
}
echo $result;
