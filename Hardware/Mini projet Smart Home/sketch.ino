// --- BLYNK CREDENTIALS ---
#define BLYNK_TEMPLATE_ID "TMPL2FLGnCbrP"
#define BLYNK_TEMPLATE_NAME "SMART HOME"
#define BLYNK_AUTH_TOKEN "d_C2tZhxDg_m0Jp1BbUnPhlL3WiuX4SZ"
#define BLYNK_PRINT Serial

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <BlynkSimpleEsp32.h>
#include <DHT.h>

// --- WOKWI WI-FI CREDENTIALS ---
const char* ssid = "Wokwi-GUEST";
const char* password = "";

// --- AWS IOT CORE CREDENTIALS & CERTIFICATES ---
const char* AWS_IOT_ENDPOINT = "a12fkugdpokbuw-ats.iot.us-east-1.amazonaws.com";
const int AWS_IOT_PORT = 8883;
const char* AWS_IOT_TOPIC = "home/telemetry";
const char* AWS_THING_NAME = "SmartHome";
const char* MQTT_PREFIX = "houssem/smarthome";

const char AWS_CERT_CA[] PROGMEM = R"EOF(
-----BEGIN CERTIFICATE-----
MIIDQTCCAimgAwIBAgITBmyfz5m/jAo54vB4ikPmljZbyjANBgkqhkiG9w0BAQsF
ADA5MQswCQYDVQQGEwJVUzEPMA0GA1UEChMGQW1hem9uMRkwFwYDVQQDExBBbWF6
b24gUm9vdCBDQSAxMB4XDTE1MDUyNjAwMDAwMFoXDTM4MDExNzAwMDAwMFowOTEL
MAkGA1UEBhMCVVMxDzANBgNVBAoTBkFtYXpvbjEZMBcGA1UEAxMQQW1hem9uIFJv
b3QgQ0EgMTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBALJ4gHHKeNXj
ca9HgFB0fW7Y14h29Jlo91ghYPl0hAEvrAIthtOgQ3pOsqTQNroBvo3bSMgHFzZM
9O6II8c+6zf1tRn4SWiw3te5djgdYZ6k/oI2peVKVuRF4fn9tBb6dNqcmzU5L/qw
IFAGbHrQgLKm+a/sRxmPUDgH3KKHOVj4utWp+UhnMJbulHheb4mjUcAwhmahRWa6
VOujw5H5SNz/0egwLX0tdHA114gk957EWW67c4cX8jJGKLhD+rcdqsq08p8kDi1L
93FcXmn/6pUCyziKrlA4b9v7LWIbxcceVOF34GfID5yHI9Y/QCB/IIDEgEw+OyQm
jgSubJrIqg0CAwEAAaNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8EBAMC
AYYwHQYDVR0OBBYEFIQYzIU07LwMlJQuCFmcx7IQTgoIMA0GCSqGSIb3DQEBCwUA
A4IBAQCY8jdaQZChGsV2USggNiMOruYou6r4lK5IpDB/G/wkjUu0yKGX9rbxenDI
U5PMCCjjmCXPI6T53iHTfIUJrU6adTrCC2qJeHZERxhlbI1Bjjt/msv0tadQ1wUs
N+gDS63pYaACbvXy8MWy7Vu33PqUXHeeE6V/Uq2V8viTO96LXFvKWlJbYK8U90vv
o/ufQJVtMVT8QtPHRh8jrdkPSHCa2XV4cdFyQzR1bldZwgJcJmApzyMZFo6IQ6XU
5MsI+yMRQ+hDKXJioaldXgjUkK642M4UwtBV8ob2xJNDd2ZhwLnoQdeXeGADbkpy
rqXRfboQnoZsG4q5WTP468SQvvG5
-----END CERTIFICATE-----
)EOF";

const char AWS_CERT_CRT[] PROGMEM = R"EOF(
-----BEGIN CERTIFICATE-----
MIIDWTCCAkGgAwIBAgIUQhun8gXxr6KgBYCIO8NtFNI/hakwDQYJKoZIhvcNAQEL
BQAwTTFLMEkGA1UECwxCQW1hem9uIFdlYiBTZXJ2aWNlcyBPPUFtYXpvbi5jb20g
SW5jLiBMPVNlYXR0bGUgU1Q9V2FzaGluZ3RvbiBDPVVTMB4XDTI2MTEyNDE2NDAw
NFoXDTQ5MTIzMTIzNTk1OVowHjEcMBoGA1UEAwwTQVdTIElvVCBDZXJ0aWZpY2F0
ZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAL+4bQBrlBZjDs2cpm1O
jpoxbHZGYY5PpD9F5Tp+YhWKVdsu05ApfMhNLhCvW6Q0P7gd/n6mj0wxLXBfCZuF
liogppvQh4rUo0oKVUyqBUFGmwE+eHMUucAGme2QVybvlox2hp2tPM7ZVW0Tkc7+
UR3AUaP1tUjL6P+cNzoBzCFRF7veD+XBwMj2T0R47B6o8DRYq1+eyuHw9XFT6kYS
spbjq7rEfVqYOqHh0DmYS1cOp2swfJbP9BcUtW0/9m0rgpXLN/+tycThFkPoZ9ra
xHgslS6RJqxePBt40ohPZ93wtth2AaSVTdqgVD4vzrdtcTjFh6lF8lrjHsDssqXI
aqMCAwEAAaNgMF4wHwYDVR0jBBgwFoAUYiRIUkotAH3aQc+9hClMgbL3ytwwHQYD
VR0OBBYEFI0OD0VCJKQyI2aNejy18+x9NwQeMAwGA1UdEwEB/wQCMAAwDgYDVR0P
AQH/BAQDAgeAMA0GCSqGSIb3DQEBCwUAA4IBAQARrLVhIHTJBPXi+w8u4HvWrviq
hNtj4M/AYe8cZhHk5RcwF8I+LIwmZ+0EMEqt/b6hHqY3lJYNSzhr2IDPjn/S2AOu
iIKmwNzGyh/5Yghuhn+HjGlSGegX/5WnVCuJzUKwoezmXBNjOVJhkNego8mHMVnf
TdayzVL9xN/rwCtNmrYCLKP8c4uZS9gChVG9XFfpqc6bULOsO1S4pdl0PNQ3PJS3
xKEwm/QE/BfExhiaeQoeoj+F0Vk6vYF1jd+bY6t59fwKyh0ZRxxUX5Scq/LyCti0
oLIxKFIkWyvQSAEEDXdhONKdCEzzU9ZmjKYnF6EU3YNHOmrrdfkg4UU6TB+A
-----END CERTIFICATE-----
)EOF";

const char AWS_CERT_PRIVATE[] PROGMEM = R"EOF(
-----BEGIN RSA PRIVATE KEY-----
MIIEpQIBAAKCAQEAv7htAGuUFmMOzZymbU6OmjFsdkZhjk+kP0XlOn5iFYpV2y7T
kCl8yE0uEK9bpDQ/uB3+fqaPTDEtcF8Jm4WWKiCmm9CHitSjSgpVTKoFQUabAT54
cxS5wAaZ7ZBXJu+WjHaGna08ztlVbRORzv5RHcBRo/W1SMvo/5w3OgHMIVEXu94P
5cHAyPZPRHjsHqjwNFirX57K4fD1cVPqRhKyluOrusR9Wpg6oeHQOZhLVw6nazB8
ls/0FxS1bT/2bSuClcs3/63JxOEWQ+hn2trEeCyVLpEmrF48G3jSiE9n3fC22HYB
pJVN2qBUPi/Ot21xOMWHqUXyWuMewOyypchqowIDAQABAoIBAHksChCC7cS8dOW1
RWa+iNihtiiG0S/N3ER1W6z9peZxWVQ/o01xO0GprhyziFse/srSgj/v64+/YTWt
i3f1FXSo0ESYpqIzRMUOBN2Ac/POuTcvEZfCmKfqRC1m1f5w3RkH7IsJq+4cZKad
AMHv8Lq6C59yM1LANhIf3LPX4PmInDq8hgVpxK9SyC7L69A58/YS4C3YXTxVu700
+n3UEszPRgUNACP6qZx8Zz9yQ6YoTARf5URieRKdOjxPqz91RGYYcoL8xj09VJhw
aSxvQj4hBRo7Jp2/Ehm9klabYoAhszwuJai7MPZ3W5vER40LXRFPYQmv+pKpe0vS
kXhNtqkCgYEA4hY1HsF2LbrIDYI13h6sLChK2xrQnQ6BTAk1+4i1MM+WyyhCwSoT
9ZyQ+R2CThaBB+1/4/vWOVjKo138v6nA7mKqelFCsmukIMwm+ImjCC918v+jS186
HlhKp0iX2idXPuzSgfuNJNY9vsJB4fspD5eXeHZWK4EMaDZ7vNULZ10CgYEA2RYx
5VTTSK+DEvgmBw7zn6/4++EytA+Nsr7nhyzeiDghROQk4pt1QoXgAXDCzMnp8G0F
j5Ly3145k2zdrAlR8c5xfBEsfosWBepVsZD8HWHtkFhS+2DiIoQvZfsCwamxiGX0
EWCUWmBRMRNuY7A3PbX+LWcBuSBbccZ8LQg/+f8CgYEAoDlWygYW54+gaRpnbJPW
NrETY7XcNAHsleNNM4aNyhrD5hQRQu28GWssvq8wAoEmTmT9Jqf6CMgpS5+3GGmI
Rij8YhUmrGVmeqvTzn1UYd+oul567lZ9TLYLqgPjQgJxbTHOebm5LGr8dS0cHbeu
QNOQ0BklNk2Naml6RbfCDi0CgYEAtr5RWG10ww5Ed7Z/RJfYjAe1wEtNxHgHX34H
JyqlVeRyVSz8w+n75vkNngjPY1dh4GvWL4uTemc2bp1JaeYankScEcXfP9NTwb0H
UEftg8qJEmbXzBc9pbLCt8V7B44TDfBNakdz+zRzhK2H0tFnX0KR6qR4td/AOuHM
bJgySv8CgYEAooy+0VZ1KgMYLOHIbiq9ebJZW3C4iXq72duQkVpn43+4MbUr1Erx
N0Owu/pF+RaAEHvU5/a6canydXA286BDMU9xzBK7bDGuAm1O0lSI7s7AE/GcGj/b
DsIBFz/ukgtbATrngn/iXrNSOxSyuxdy3kZ6xNO1nTPl6xlnn2FpJJE=
-----END RSA PRIVATE KEY-----
)EOF";

// --- PIN DEFINITIONS (IDENTICAL TO HARDWARE & WOKWI) ---
#define DHTPIN        23  // DHT22 in Wokwi (DHT11 on physical board)
#define DHTTYPE       DHT22
#define PIR_PIN       13  // PIR Motion Sensor OUT
#define BUZZER_PIN    22  // Active Buzzer Positive
#define LDR_PIN       32  // LDR Pin (using internal pull-up)

#define LED_WHITE     4   // Studio Room Light (PWM Dimmable)
#define LED_RED_ALERT 18  // Security Intrusion Alert Indicator
#define LED_RED_CURT  19  // Simulated Curtains (ON = Open, OFF = Closed)
#define LED_GREEN_GAR 21  // Simulated Garage Gate (ON = Open, OFF = Closed)

// --- PWM CONFIGURATION ---
const int PWM_FREQ = 5000;
const int PWM_RESOLUTION = 8; // 8-bit (0 - 255)
const int MAX_BRIGHTNESS = 255;

DHT dht(DHTPIN, DHTTYPE);
WiFiClientSecure awsNet;
PubSubClient awsClient(awsNet);

// --- OPERATIONAL STATES ---
bool motionDetectorEnabled = true; // V5
bool alarmRinging = false;         // V3
int lastMotionState = LOW;

bool mainLightOn = true;           // V6
bool autoLightMode = true;         // V10
int manualBrightnessPercent = 100; // V9
int whiteLedBrightness = 0;
int lastPublishedPwm = -1;

bool garageOpenState = false;      // V7
bool curtainsOpenState = false;    // V8

// --- NON-BLOCKING TIMERS ---
unsigned long lastBuzzerToggle = 0;
bool buzzerPulseState = false;
unsigned long lastTelemetryTime = 0;
const unsigned long TELEMETRY_INTERVAL = 5000;

unsigned long lastWifiRetry = 0;
unsigned long lastAwsReconnectAttempt = 0;
unsigned long lastBlynkReconnectAttempt = 0;

String topic(const char* suffix) {
  return String(MQTT_PREFIX) + "/" + String(suffix);
}

void publishAws(const char* suffix, const char* payload, bool retained = false) {
  if (awsClient.connected()) {
    awsClient.publish(topic(suffix).c_str(), payload, retained);
  }
}

void updateWhiteLed(int ldrRaw) {
  if (!mainLightOn) {
    whiteLedBrightness = 0;
    ledcWrite(LED_WHITE, 0);
  } else if (autoLightMode) {
    int targetBrightness = map(ldrRaw, 800, 3600, 0, MAX_BRIGHTNESS);
    whiteLedBrightness = constrain(targetBrightness, 0, MAX_BRIGHTNESS);
    ledcWrite(LED_WHITE, whiteLedBrightness);
  } else {
    whiteLedBrightness = map(constrain(manualBrightnessPercent, 0, 100), 0, 100, 0, MAX_BRIGHTNESS);
    ledcWrite(LED_WHITE, whiteLedBrightness);
  }

  if (abs(whiteLedBrightness - lastPublishedPwm) >= 5 || (whiteLedBrightness == 0 && lastPublishedPwm != 0)) {
    lastPublishedPwm = whiteLedBrightness;
    publishAws("light/pwm", String(whiteLedBrightness).c_str(), true);
  }
}

// --- UNIFIED STATE SETTERS (Keep Blynk, AWS IoT & Wokwi in Sync) ---
void setMotionDetector(bool enabled) {
  motionDetectorEnabled = enabled;
  if (Blynk.connected()) Blynk.virtualWrite(V5, motionDetectorEnabled ? 1 : 0);
  publishAws("detector", motionDetectorEnabled ? "ON" : "OFF", true);

  if (!motionDetectorEnabled) {
    alarmRinging = false;
    buzzerPulseState = false;
    lastMotionState = LOW;
    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(LED_RED_ALERT, LOW);
    if (Blynk.connected()) {
      Blynk.virtualWrite(V3, 0);
      Blynk.virtualWrite(V4, 0);
    }
    publishAws("alarm", "STOPPED", true);
  } else {
    lastMotionState = digitalRead(PIR_PIN);
  }
}

void setMainLight(bool on) {
  mainLightOn = on;
  if (Blynk.connected()) Blynk.virtualWrite(V6, mainLightOn ? 1 : 0);
  updateWhiteLed(analogRead(LDR_PIN));
  publishAws("light/power", mainLightOn ? "ON" : "OFF", true);
}

void setLightMode(bool autoMode) {
  autoLightMode = autoMode;
  if (Blynk.connected()) Blynk.virtualWrite(V10, autoLightMode ? 1 : 0);
  updateWhiteLed(analogRead(LDR_PIN));
  publishAws("light/mode", autoLightMode ? "AUTO" : "MANUAL", true);
}

void setManualBrightness(int percent) {
  manualBrightnessPercent = constrain(percent, 0, 100);
  autoLightMode = false;
  if (Blynk.connected()) {
    Blynk.virtualWrite(V9, manualBrightnessPercent);
    Blynk.virtualWrite(V10, 0);
  }
  updateWhiteLed(analogRead(LDR_PIN));
  publishAws("light/brightness", String(manualBrightnessPercent).c_str(), true);
  publishAws("light/mode", "MANUAL", true);
}

void setGarage(bool open) {
  garageOpenState = open;
  digitalWrite(LED_GREEN_GAR, garageOpenState ? HIGH : LOW);
  if (Blynk.connected()) Blynk.virtualWrite(V7, garageOpenState ? 1 : 0);
  publishAws("garage", garageOpenState ? "ON" : "OFF", true);
}

void setCurtains(bool open) {
  curtainsOpenState = open;
  digitalWrite(LED_RED_CURT, curtainsOpenState ? HIGH : LOW);
  if (Blynk.connected()) Blynk.virtualWrite(V8, curtainsOpenState ? 1 : 0);
  publishAws("curtains", curtainsOpenState ? "ON" : "OFF", true);
}

void stopAlarm() {
  alarmRinging = false;
  buzzerPulseState = false;
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(LED_RED_ALERT, LOW);
  if (Blynk.connected()) {
    Blynk.virtualWrite(V3, 0);
    Blynk.virtualWrite(V4, (motionDetectorEnabled && digitalRead(PIR_PIN) == HIGH) ? 1 : 0);
  }
  publishAws("alarm", "STOPPED", true);
}

// --- INCOMING AWS IOT CORE COMMAND HANDLER ---
void awsCallback(char* rawTopic, byte* payload, unsigned int length) {
  String t = String(rawTopic);
  String msg;
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }
  msg.trim();
  String upperMsg = msg;
  upperMsg.toUpperCase();

  bool isTrue = (upperMsg == "ON" || upperMsg == "1" || upperMsg == "TRUE" || upperMsg == "OPEN");

  if (t == topic("light/power/set")) {
    setMainLight(isTrue);
  } else if (t == topic("light/mode/set")) {
    setLightMode(upperMsg == "AUTO" || upperMsg == "1" || upperMsg == "ON");
  } else if (t == topic("light/brightness/set")) {
    setManualBrightness(msg.toInt());
  } else if (t == topic("garage/set")) {
    setGarage(isTrue);
  } else if (t == topic("curtains/set")) {
    setCurtains(isTrue);
  } else if (t == topic("detector/set")) {
    setMotionDetector(isTrue);
  } else if (t == topic("alarm/set")) {
    if (upperMsg == "STOP" || upperMsg == "OFF" || upperMsg == "0") {
      stopAlarm();
    }
  }
}

// --- BLYNK VIRTUAL PIN HANDLERS ---
BLYNK_CONNECTED() {
  Serial.println("Connected to Blynk!");
  Blynk.syncVirtual(V5, V6, V7, V8, V9, V10);
  Blynk.virtualWrite(V3, alarmRinging ? 1 : 0);
}

BLYNK_WRITE(V5)  { setMotionDetector(param.asInt() == 1); }
BLYNK_WRITE(V6)  { setMainLight(param.asInt() == 1); }
BLYNK_WRITE(V10) { setLightMode(param.asInt() == 1); }
BLYNK_WRITE(V9)  { setManualBrightness(param.asInt()); }
BLYNK_WRITE(V7)  { setGarage(param.asInt() == 1); }
BLYNK_WRITE(V8)  { setCurtains(param.asInt() == 1); }
BLYNK_WRITE(V3)  { if (param.asInt() == 0 || alarmRinging) stopAlarm(); }

// --- SERIAL COMMAND HANDLER ---
void handleSerialCommands() {
  if (Serial.available() > 0) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    cmd.toUpperCase();

    if (cmd == "LIGHT_ON") {
      setMainLight(true);
      Serial.println("[CMD] Main Light: ON");
    } else if (cmd == "LIGHT_OFF") {
      setMainLight(false);
      Serial.println("[CMD] Main Light: OFF");
    } else if (cmd == "AUTO_ON") {
      setLightMode(true);
      Serial.println("[CMD] Light Mode: AUTO (LDR)");
    } else if (cmd == "AUTO_OFF") {
      setLightMode(false);
      Serial.println("[CMD] Light Mode: MANUAL");
    } else if (cmd.startsWith("BRIGHTNESS ")) {
      int val = cmd.substring(11).toInt();
      setManualBrightness(val);
      Serial.print("[CMD] Manual Brightness: ");
      Serial.print(manualBrightnessPercent);
      Serial.println("%");
    } else if (cmd == "GARAGE_OPEN") {
      setGarage(true);
      Serial.println("[CMD] Garage: OPEN");
    } else if (cmd == "GARAGE_CLOSE") {
      setGarage(false);
      Serial.println("[CMD] Garage: CLOSED");
    } else if (cmd == "CURTAINS_OPEN") {
      setCurtains(true);
      Serial.println("[CMD] Curtains: OPEN");
    } else if (cmd == "CURTAINS_CLOSE") {
      setCurtains(false);
      Serial.println("[CMD] Curtains: CLOSED");
    } else if (cmd == "DETECTOR_ON") {
      setMotionDetector(true);
      Serial.println("[CMD] Motion Detector: ARMED");
    } else if (cmd == "DETECTOR_OFF") {
      setMotionDetector(false);
      Serial.println("[CMD] Motion Detector: DISARMED");
    } else if (cmd == "ALARM_STOP") {
      stopAlarm();
      Serial.println("[CMD] Alarm Buzzer: STOPPED (Detector remains armed)");
    }
  }
}

// --- PERIODIC TELEMETRY (BLYNK + AWS IOT CORE + SERIAL JSON) ---
void sendTelemetry() {
  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  if (isnan(temp)) temp = 0.0;
  if (isnan(hum)) hum = 0.0;

  int ldrRaw = analogRead(LDR_PIN);
  int brightnessPercent = constrain(map(ldrRaw, 3600, 800, 0, 100), 0, 100);
  int motion = motionDetectorEnabled ? digitalRead(PIR_PIN) : 0;

  if (Blynk.connected()) {
    Blynk.virtualWrite(V0, temp);
    Blynk.virtualWrite(V1, hum);
    Blynk.virtualWrite(V2, brightnessPercent);
    Blynk.virtualWrite(V4, (motion == HIGH || alarmRinging) ? 1 : 0);
  }

  String json = "{";
  json += "\"temp\":" + String(temp, 1) + ",";
  json += "\"hum\":" + String(hum, 1) + ",";
  json += "\"light_raw\":" + String(ldrRaw) + ",";
  json += "\"brightness_pct\":" + String(brightnessPercent) + ",";
  json += "\"main_light_on\":" + String(mainLightOn ? "true" : "false") + ",";
  json += "\"auto_light\":" + String(autoLightMode ? "true" : "false") + ",";
  json += "\"manual_brightness\":" + String(manualBrightnessPercent) + ",";
  json += "\"led_pwm\":" + String(whiteLedBrightness) + ",";
  json += "\"detector_enabled\":" + String(motionDetectorEnabled ? "true" : "false") + ",";
  json += "\"motion\":" + String(motion) + ",";
  json += "\"alarm_ringing\":" + String(alarmRinging ? "true" : "false") + ",";
  json += "\"garage_open\":" + String(garageOpenState ? "true" : "false") + ",";
  json += "\"curtains_open\":" + String(curtainsOpenState ? "true" : "false");
  json += "}";

  if (awsClient.connected()) {
    awsClient.publish(AWS_IOT_TOPIC, json.c_str());
    publishAws("telemetry", json.c_str(), false);
    publishAws("temp", String(temp, 1).c_str(), false);
    publishAws("hum", String(hum, 1).c_str(), false);
    publishAws("brightness", String(brightnessPercent).c_str(), false);
    publishAws("motion", (motion == HIGH || alarmRinging) ? "1" : "0", false);
  }

  Serial.println(json);
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true);
  delay(100);
  WiFi.begin(ssid, password);

  Serial.print("Connecting to ");
  Serial.print(ssid);

  unsigned long startAttempt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 15000) {
    delay(250);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println();
    Serial.print("Wi-Fi connected! IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println();
    Serial.print("Wi-Fi timeout (status=");
    Serial.print(WiFi.status());
    Serial.println(") - will retry");
  }
}

bool reconnectAWS() {
  if (awsClient.connect(AWS_THING_NAME)) {
    Serial.println("Connected to AWS IoT Core!");
    awsClient.subscribe(topic("light/power/set").c_str());
    awsClient.subscribe(topic("light/mode/set").c_str());
    awsClient.subscribe(topic("light/brightness/set").c_str());
    awsClient.subscribe(topic("garage/set").c_str());
    awsClient.subscribe(topic("curtains/set").c_str());
    awsClient.subscribe(topic("detector/set").c_str());
    awsClient.subscribe(topic("alarm/set").c_str());

    publishAws("light/power", mainLightOn ? "ON" : "OFF", true);
    publishAws("light/mode", autoLightMode ? "AUTO" : "MANUAL", true);
    publishAws("light/brightness", String(manualBrightnessPercent).c_str(), true);
    publishAws("light/pwm", String(whiteLedBrightness).c_str(), true);
    publishAws("garage", garageOpenState ? "ON" : "OFF", true);
    publishAws("curtains", curtainsOpenState ? "ON" : "OFF", true);
    publishAws("detector", motionDetectorEnabled ? "ON" : "OFF", true);
    publishAws("alarm", alarmRinging ? "TRIGGERED" : "STOPPED", true);
  } else {
    Serial.print("AWS IoT Core connection failed, rc=");
    Serial.println(awsClient.state());
  }
  return awsClient.connected();
}

void setup() {
  Serial.begin(115200);

  pinMode(PIR_PIN, INPUT);
  pinMode(LDR_PIN, INPUT_PULLUP);

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_RED_ALERT, OUTPUT);
  pinMode(LED_RED_CURT, OUTPUT);
  pinMode(LED_GREEN_GAR, OUTPUT);

  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(LED_RED_ALERT, LOW);
  digitalWrite(LED_RED_CURT, LOW);
  digitalWrite(LED_GREEN_GAR, LOW);

  ledcAttach(LED_WHITE, PWM_FREQ, PWM_RESOLUTION);
  ledcWrite(LED_WHITE, 0);

  dht.begin();
  connectWiFi();

  // Non-blocking Blynk setup
  Blynk.config(BLYNK_AUTH_TOKEN);
  Blynk.connect(1500);

  awsNet.setCACert(AWS_CERT_CA);
  awsNet.setCertificate(AWS_CERT_CRT);
  awsNet.setPrivateKey(AWS_CERT_PRIVATE);
  awsClient.setServer(AWS_IOT_ENDPOINT, AWS_IOT_PORT);
  awsClient.setCallback(awsCallback);
  awsClient.setBufferSize(512);

  reconnectAWS();

  Serial.println("=== SMART HOME WOKWI SIMULATION READY ===");
  Serial.println("Commands: LIGHT_ON, LIGHT_OFF, AUTO_ON, AUTO_OFF, BRIGHTNESS <0-100>, GARAGE_OPEN/CLOSE, CURTAINS_OPEN/CLOSE, DETECTOR_ON/OFF, ALARM_STOP");
  sendTelemetry();
  lastTelemetryTime = millis();
}

void loop() {
  unsigned long now = millis();

  if (WiFi.status() != WL_CONNECTED) {
    if (now - lastWifiRetry >= 5000) {
      lastWifiRetry = now;
      connectWiFi();
    }
    return;
  }

  // 1. Non-blocking Blynk loop
  if (Blynk.connected()) {
    Blynk.run();
  } else if (now - lastBlynkReconnectAttempt >= 10000) {
    lastBlynkReconnectAttempt = now;
    Blynk.connect(500);
  }

  // 2. Non-blocking AWS IoT Core loop
  if (!awsClient.connected()) {
    if (now - lastAwsReconnectAttempt >= 5000) {
      lastAwsReconnectAttempt = now;
      if (reconnectAWS()) lastAwsReconnectAttempt = 0;
    }
  } else {
    awsClient.loop();
  }

  // 3. Serial Monitor Commands
  handleSerialCommands();

  // 4. Update White LED (Auto LDR or Manual Brightness)
  updateWhiteLed(analogRead(LDR_PIN));

  // 5. PIR Motion Detector
  if (motionDetectorEnabled) {
    int motion = digitalRead(PIR_PIN);
    if (motion == HIGH && lastMotionState == LOW) {
      alarmRinging = true;
      if (Blynk.connected()) {
        Blynk.virtualWrite(V3, 1);
        Blynk.virtualWrite(V4, 1);
      }
      publishAws("alarm", "TRIGGERED", true);
      Serial.println("[ALERT] Motion detected! Alarm triggered infinitely until ALARM_STOP.");
    }
    lastMotionState = motion;
  } else {
    alarmRinging = false;
    lastMotionState = LOW;
  }

  // 6. Non-blocking infinite alarm pulse (75ms ON / 40ms OFF)
  if (alarmRinging) {
    digitalWrite(LED_RED_ALERT, HIGH);
    if (buzzerPulseState && (now - lastBuzzerToggle >= 75)) {
      buzzerPulseState = false;
      lastBuzzerToggle = now;
      digitalWrite(BUZZER_PIN, LOW);
    } else if (!buzzerPulseState && (now - lastBuzzerToggle >= 40)) {
      buzzerPulseState = true;
      lastBuzzerToggle = now;
      digitalWrite(BUZZER_PIN, HIGH);
    }
  } else {
    digitalWrite(LED_RED_ALERT, LOW);
    digitalWrite(BUZZER_PIN, LOW);
    buzzerPulseState = false;
  }

  // 7. Periodic Telemetry (Blynk + AWS IoT Core + Serial JSON)
  if (now - lastTelemetryTime >= TELEMETRY_INTERVAL) {
    lastTelemetryTime = now;
    sendTelemetry();
  }
}