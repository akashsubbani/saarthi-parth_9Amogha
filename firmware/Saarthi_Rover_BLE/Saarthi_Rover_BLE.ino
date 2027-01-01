/*
  SAARTHI ROVER - Bluetooth firmware for the ESP32 DevKit V1
  ----------------------------------------------------------
  Four TT motors on one L298N (left pair, right pair) and a 4-servo arm
  wired straight to the ESP32. The website sends short text commands over Bluetooth Low Energy
  (Nordic UART Service). Connect with the website's Connect button, not from the
  phone's Bluetooth settings.

  The wiring differs from the earlier firmware: see the pins below. No PCA9685 is used.
  Arduino IDE: board package "esp32 by Espressif Systems" 3.x or 4.x,
  board "DOIT ESP32 DEVKIT V1". No extra libraries are needed.

  Commands (one per write, or several joined with ';')
    F B L R FL FR [ms]   drive. With a time it stops by itself; without one it
                         runs until the next command
    S                    stop the wheels
    X                    stop everything: wheels and arm
    V n                  wheel speed 0-100 %
    A b s e g            move the arm: base shoulder elbow gripper in degrees,
                         -1 leaves that joint where it is
    AV n                 arm speed 10-180 degrees a second
    N b s e g            lowest angle allowed for each servo (kept when switched off)
    M b s e g            highest angle allowed for each servo (kept when switched off)
    D b s e g            default position, used at every switch-on (kept when switched off)
    D                    replies with the N, M and D that are set
    HB                   heartbeat from the website (no reply)
    PING                 replies PONG
  Replies
    DONE                 a timed drive finished
    REACHED              the arm arrived
    LIMIT                the arm stopped because it would hit the rover or the floor
    STAT <move> <speed>  twice a second, and at once when the movement changes
    A b s e g <I|M>      where the arm is, idle or moving. "A NONE" = servos could not start
  Replies stay within 20 characters, the smallest Bluetooth packet.
*/

#include <Arduino.h>
#include <Preferences.h>
#include <esp_arduino_version.h>
#if ESP_ARDUINO_VERSION_MAJOR >= 4
  #include <BLE.h>          // board package 4.x
  #define NEW_BLE_API 1
#else
  #include <BLEDevice.h>    // board package 2.x / 3.x
  #include <BLEServer.h>
  #include <BLEUtils.h>
  #include <BLE2902.h>
  #define NEW_BLE_API 0
#endif

// ---------------- Change these to suit your rover ----------------
const char *BLE_NAME = "Saarthi";        // keep "Saarthi" at the start, the website looks for it
const bool LEFT_INVERT = true;           // true if the left wheels run backwards
const bool RIGHT_INVERT = false;         // true if the right wheels run backwards
const float MOTOR_RATED_VOLTS = 6.0;     // yellow TT motors are 3 to 6 V
const float BATTERY_FULL_VOLTS = 8.4;    // two Li-ion cells in series, fully charged
const float DRIVER_DROP_VOLTS = 1.8;     // lost inside the L298N
const int MIN_PWM = 100;                 // raise this if the motors hum but don't turn
const int TURN_PERCENT = 80;             // turning on the spot, as a % of the drive speed
const int ARC_INNER_PERCENT = 35;        // inner wheels on a forward-left or forward-right curve
const bool ARM_GUARD = true;             // stop the arm before it hits the rover or the floor

// ---------------- Pins ----------------
const int PIN_ENA = 27, PIN_IN1 = 13, PIN_IN2 = 14;   // L298N, left pair (OUT1, OUT2)
const int PIN_ENB = 23, PIN_IN3 = 26, PIN_IN4 = 4;    // L298N, right pair (OUT3, OUT4)
const int PIN_SERVO[4] = {12, 33, 25, 15};            // base, shoulder, elbow, gripper
const int PIN_LED = 2;                                // blue light on the board: on = connected
const int PWM_HZ = 1000;

// ---------------- Arm ----------------
// Joint order everywhere: 0 base, 1 shoulder, 2 elbow, 3 gripper.
// All servos at 90 = arm facing forward, pointing straight up, jaws half open.
const int SERVO_HZ = 50, SERVO_BITS = 14;
const int SERVO_MIN_US = 500;            // 0 degrees
const int SERVO_MAX_US = 2500;           // 180 degrees
const float JOINT_MIN[4] = {0, 0, 0, 55};
const float JOINT_MAX[4] = {180, 180, 180, 125};
const uint32_t ARM_TICK_MS = 20;

// Set from the website (Arm setup) and kept in the ESP32's memory.
float jointLow[4] = {0, 0, 0, 55};
float jointHigh[4] = {180, 180, 180, 125};
float jointDefault[4] = {90, 90, 90, 90};
Preferences memory;

float jointAt[4] = {90, 90, 90, 90};     // where each servo is told to be right now
float jointTo[4] = {90, 90, 90, 90};     // where it is going
float armSpeed = 60;                     // degrees a second
bool armReady = false;
bool armMoving = false;
bool armChanged = true;                  // position not yet reported

// ---------------- Bluetooth (Nordic UART Service) ----------------
#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"
#if NEW_BLE_API
BLEServer server;
BLECharacteristic txChar;
#else
BLEServer *server = nullptr;
BLECharacteristic *txChar = nullptr;
#endif
volatile bool linked = false;
bool wasLinked = false;

// Commands are handed from the Bluetooth task to loop() through this buffer.
portMUX_TYPE rxMux = portMUX_INITIALIZER_UNLOCKED;
char rxBuffer[512];
size_t rxLen = 0;

// ---------------- Wheels ----------------
enum Move : uint8_t { M_STOP, M_FWD, M_BACK, M_LEFT, M_RIGHT, M_FL, M_FR };
const char *MOVE_NAMES[] = {"STOP", "F", "B", "L", "R", "FL", "FR"};
Move current = M_STOP;
uint32_t moveStarted = 0, moveFor = 0;   // moveFor 0 = until the next command
int speedPercent = 70;
bool heartbeatSeen = false;
uint32_t lastHeard = 0;
const uint32_t SILENCE_MS = 1500;        // website gone quiet: stop

void notify(const String &msg) {
  Serial.println("-> " + msg);
  if (!linked || !txChar) return;
#if NEW_BLE_API
  txChar.setValue((const uint8_t *)msg.c_str(), msg.length());
  txChar.notify();
#else
  txChar->setValue((uint8_t *)msg.c_str(), msg.length());
  txChar->notify();
#endif
}

int maxPwm() {
  float share = MOTOR_RATED_VOLTS / (BATTERY_FULL_VOLTS - DRIVER_DROP_VOLTS);
  return share >= 1.0f ? 255 : (int)(255 * share);
}
int pwmFor(int percent) {
  if (percent <= 0) return 0;
  return map(constrain(percent, 1, 100), 1, 100, min(MIN_PWM, maxPwm()), maxPwm());
}
// speed -100..100. Both IN pins LOW with EN on is a brake, so 0 stops at once.
void drivePair(int en, int in1, int in2, int speed, bool invert) {
  if (invert) speed = -speed;
  analogWrite(en, 0);                    // never change direction while powered
  digitalWrite(in1, speed > 0 ? HIGH : LOW);
  digitalWrite(in2, speed < 0 ? HIGH : LOW);
  analogWrite(en, speed == 0 ? 255 : pwmFor(abs(speed)));
}
void setWheels(int left, int right) {
  drivePair(PIN_ENA, PIN_IN1, PIN_IN2, left, LEFT_INVERT);
  drivePair(PIN_ENB, PIN_IN3, PIN_IN4, right, RIGHT_INVERT);
}
void applyMove(Move m) {
  const int s = speedPercent, t = s * TURN_PERCENT / 100, inner = s * ARC_INNER_PERCENT / 100;
  switch (m) {
    case M_FWD:   setWheels(s, s); break;
    case M_BACK:  setWheels(-s, -s); break;
    case M_LEFT:  setWheels(-t, t); break;
    case M_RIGHT: setWheels(t, -t); break;
    case M_FL:    setWheels(inner, s); break;
    case M_FR:    setWheels(s, inner); break;
    default:      setWheels(0, 0); break;
  }
  current = m;
}
void startMove(Move m, uint32_t ms) { applyMove(m); moveStarted = millis(); moveFor = ms; }
void stopWheels() { startMove(M_STOP, 0); }

// [guard]
// Keeps the arm from hitting the rover or the floor. A few points on the forearm,
// gripper and jaws are followed from the joint angles and checked against boxes
// around the deck, wheels and boards. Sizes in mm, taken from the 3D model:
// x forward, y up, z to the rover's right. js/arm.js holds the same numbers.
struct Box { float x0, x1, top, z0, z1; };
const Box SOLID[] = {
  {-1000, 1000, 0, -1000, 1000},                                   // floor
  {-100, 100, 60, -70, 70},                                        // deck
  {26, 98, 68, -100, -69}, {26, 98, 68, 69, 100},                  // front wheels
  {-98, -26, 68, -100, -69}, {-98, -26, 68, 69, 100},              // back wheels
  {-80, -30, 88, 12, 60},                                          // L298N
  {-81, -9, 76, -64, -20},                                         // ESP32
  {11, 79, 75, -66, -34},                                          // PCA9685
  {-14, 14, 67, 21, 70},                                           // buck converter
  {11, 79, 88, -34, 34},                                           // arm tower
};
const float BODY_GAP = 8;                // mm to stay clear of the rover itself (not the floor)
const float BASE_X = 45, SHOULDER_Y = 114, UPPER_ARM = 65;

// How far the arm would be inside something, or inside the gap around the rover, in mm.
// 0 or less is clear.
float armDepth(const float j[4]) {
  const float rad = 0.01745329f;
  const float yaw = (j[0] - 90) * rad, s = j[1] * rad, f = (j[1] + j[2] - 90) * rad;
  const float cy = cosf(yaw), sy = sinf(yaw), cf = cosf(f), sf = sinf(f);
  const float open = 90 - j[3];           // the gripper opens towards the lower angles
  const float tip = open > 0 ? 119 - open * 0.45f : 119;           // jaws get shorter as they open
  const float half = open > 0 ? 30 + open * 0.55f : 30 + open * 0.25f;
  const float zl = 12.3f - half, zr = 12.3f + half;
  // along the forearm from the elbow, towards its upper side, sideways
  const float P[][3] = {
    {tip, 17, zl}, {tip, 17, zr}, {tip, 5, zl}, {tip, 5, zr}, {tip, 11, 12},
    {98, 17, zl}, {98, 17, zr}, {98, 5, zl}, {98, 5, zr}, {108, 17, -9}, {108, 17, 34}, {75, 14, -5}, {75, 14, 48},
    {86, -11, -5}, {86, -11, 48}, {72, -24, 12}, {72, -24, 44}, {82, -24, 12}, {82, -24, 44},
    {59, -11, -5}, {59, -11, 48}, {59, 11, -5}, {59, 11, 48},
    {30, -11, 2}, {30, -11, 22}, {30, 11, 2}, {30, 11, 22}, {-21, 0, 2}, {-21, 0, 22},
  };
  const float ex = UPPER_ARM * cosf(s), ey = SHOULDER_Y + UPPER_ARM * sinf(s);
  float worst = -1000;
  for (const auto &p : P) {
    const float r = ex + p[0] * cf - p[1] * sf, y = ey + p[0] * sf + p[1] * cf;
    const float x = BASE_X + r * cy + p[2] * sy, z = p[2] * cy - r * sy;
    for (const Box &b : SOLID) {
      float d = min(min(min(x - b.x0, b.x1 - x), min(z - b.z0, b.z1 - z)), b.top - y);
      if (&b != SOLID) d += BODY_GAP;      // the first box is the floor
      if (d > worst) worst = d;
    }
  }
  return worst;
}
// [/guard]

// ---------------- Servos, straight from the ESP32 pins ----------------
void servoWrite(int joint, float angle) {
  const float us = SERVO_MIN_US + angle * (SERVO_MAX_US - SERVO_MIN_US) / 180.0f;
  ledcWrite(PIN_SERVO[joint], (uint32_t)lroundf(us * (1 << SERVO_BITS) * SERVO_HZ / 1000000.0f));
}
// ---------------- Default position and danger zones ----------------
void checkSetup() {
  for (int c = 0; c < 4; c++) {
    jointLow[c] = constrain(jointLow[c], JOINT_MIN[c], JOINT_MAX[c]);
    jointHigh[c] = constrain(jointHigh[c], jointLow[c], JOINT_MAX[c]);
    jointDefault[c] = constrain(jointDefault[c], jointLow[c], jointHigh[c]);
  }
  if (armDepth(jointDefault) > 0)          // never start up inside the rover or the floor
    for (int c = 0; c < 4; c++) jointDefault[c] = constrain(90.0f, jointLow[c], jointHigh[c]);
}
void loadSetup() {
  uint8_t b[12];
  memory.begin("saarthi", false);
  if (memory.getBytesLength("arm") == sizeof b && memory.getBytes("arm", b, sizeof b) == sizeof b)
    for (int c = 0; c < 4; c++) { jointLow[c] = b[c]; jointHigh[c] = b[4 + c]; jointDefault[c] = b[8 + c]; }
  checkSetup();
}
void saveSetup() {
  checkSetup();
  uint8_t b[12];
  for (int c = 0; c < 4; c++) { b[c] = jointLow[c]; b[4 + c] = jointHigh[c]; b[8 + c] = jointDefault[c]; }
  memory.putBytes("arm", b, sizeof b);
}
void reportSetup(char name, const float v[4]) {
  char line[24];
  snprintf(line, sizeof line, "%c %d %d %d %d", name, (int)v[0], (int)v[1], (int)v[2], (int)v[3]);
  notify(line);
}

// At every switch-on each servo goes to its own default position, set on the website.
void startArm() {
  armReady = true;
  for (int c = 0; c < 4; c++) jointAt[c] = jointTo[c] = jointDefault[c];
  for (int c : {1, 2, 0, 3}) {           // one at a time; shoulder and elbow move before the base turns
    if (!ledcAttach(PIN_SERVO[c], SERVO_HZ, SERVO_BITS)) { armReady = false; return; }
    servoWrite(c, jointAt[c]);
    delay(400);
  }
}

void holdArm() { for (int c = 0; c < 4; c++) jointTo[c] = jointAt[c]; armMoving = false; armChanged = true; }

void updateArm() {
  static uint32_t last = 0;
  const uint32_t now = millis();
  if (!armReady || !armMoving || now - last < ARM_TICK_MS) return;
  last = now;

  // All joints start and finish together.
  float far = 0, next[4];
  for (int c = 0; c < 4; c++) far = max(far, fabsf(jointTo[c] - jointAt[c]));
  const float step = armSpeed * ARM_TICK_MS / 1000.0f, share = far <= step ? 1 : step / far;
  for (int c = 0; c < 4; c++) next[c] = share >= 1 ? jointTo[c] : jointAt[c] + (jointTo[c] - jointAt[c]) * share;

  if (ARM_GUARD) {                       // moving away from trouble is always allowed
    const float depth = armDepth(next);
    if (depth > 0 && depth >= armDepth(jointAt)) { holdArm(); notify("LIMIT"); return; }
  }
  for (int c = 0; c < 4; c++) {
    if (next[c] != jointAt[c]) servoWrite(c, next[c]);
    jointAt[c] = next[c];
  }
  armChanged = true;
  if (share >= 1) { armMoving = false; notify("REACHED"); }
}

void reportArm() {
  static uint32_t last = 0;
  const uint32_t now = millis();
  if (!linked || !(now - last >= 1000 || (armChanged && now - last >= 100))) return;
  last = now;
  armChanged = false;
  if (!armReady) { notify("A NONE"); return; }
  char line[24];
  snprintf(line, sizeof line, "A %d %d %d %d %c", (int)lroundf(jointAt[0]), (int)lroundf(jointAt[1]),
           (int)lroundf(jointAt[2]), (int)lroundf(jointAt[3]), armMoving ? 'M' : 'I');
  notify(line);
}

// ---------------- Commands ----------------
bool parseMove(const char *w, Move &m) {
  for (int i = M_FWD; i <= M_FR; i++) if (!strcmp(w, MOVE_NAMES[i])) { m = (Move)i; return true; }
  return false;
}

void handleCommand(char *line) {
  char *save = nullptr;
  char *word = strtok_r(line, " \t\r", &save);
  if (!word) return;
  for (char *p = word; *p; p++) *p = toupper(*p);
  long n[4];
  int count = 0;
  for (char *t; count < 4 && (t = strtok_r(nullptr, " \t\r", &save)); count++) {
    char *end;
    n[count] = strtol(t, &end, 10);
    if (*end) { notify("ERR NUMBER"); return; }
  }
  lastHeard = millis();

  Move m;
  if (!strcmp(word, "HB")) heartbeatSeen = true;
  else if (parseMove(word, m)) startMove(m, count ? constrain(n[0], 50L, 10000L) : 0);
  else if (!strcmp(word, "S")) stopWheels();
  else if (!strcmp(word, "X")) { stopWheels(); holdArm(); }
  else if (!strcmp(word, "V") && count == 1) {
    speedPercent = constrain(n[0], 0L, 100L);
    if (current != M_STOP) applyMove(current);
  }
  else if (!strcmp(word, "A") && count == 4) {
    if (!armReady) { notify("A NONE"); return; }
    for (int c = 0; c < 4; c++)
      jointTo[c] = n[c] < 0 ? jointAt[c] : constrain((float)n[c], jointLow[c], jointHigh[c]);
    armMoving = true;
  }
  else if (!strcmp(word, "AV") && count == 1) armSpeed = constrain(n[0], 10L, 180L);
  else if ((!strcmp(word, "N") || !strcmp(word, "M") || !strcmp(word, "D")) && count == 4) {
    float *to = *word == 'N' ? jointLow : *word == 'M' ? jointHigh : jointDefault;
    for (int c = 0; c < 4; c++) to[c] = constrain(n[c], 0L, 180L);
    saveSetup();
    reportSetup(*word, to);
  }
  else if (!strcmp(word, "D") && count == 0) { reportSetup('N', jointLow); reportSetup('M', jointHigh); reportSetup('D', jointDefault); }
  else if (!strcmp(word, "PING")) notify("PONG");
  else notify("ERR UNKNOWN");
}

void handleText(char *text) {
  char *save = nullptr;
  for (char *line = strtok_r(text, ";\n", &save); line; line = strtok_r(nullptr, ";\n", &save)) handleCommand(line);
}

// ---------------- Bluetooth setup ----------------
// Runs in the Bluetooth task: copy only.
void queueIncoming(const String &v) {
  portENTER_CRITICAL(&rxMux);
  const size_t n = v.length();
  if (rxLen + n + 1 <= sizeof(rxBuffer)) {
    memcpy(rxBuffer + rxLen, v.c_str(), n);
    rxLen += n;
    rxBuffer[rxLen++] = '\n';
  }
  portEXIT_CRITICAL(&rxMux);
}

#if NEW_BLE_API
void setupBle() {
  BLE.begin(BLE_NAME);
  server = BLE.createServer();
  server.onConnect([](BLEServer &, const BLEConnInfo &) { linked = true; });
  server.onDisconnect([](BLEServer &, const BLEConnInfo &, uint8_t) { linked = false; });
  server.advertiseOnDisconnect(true);
  BLEService svc = server.createService(BLEUUID(NUS_SERVICE));
  txChar = svc.createCharacteristic(BLEUUID(NUS_TX), BLEProperty::Notify, BLEPermission::None);
  BLECharacteristic rx = svc.createCharacteristic(
      BLEUUID(NUS_RX), BLEProperty::Write | BLEProperty::WriteNR, BLEPermission::WriteOpen);
  rx.onWrite([](BLECharacteristic &c, const BLEConnInfo &) { queueIncoming(c.getStringValue()); });
  server.start();
  BLE.getAdvertising().addServiceUUID(BLEUUID(NUS_SERVICE));
  BLE.startAdvertising();
}
void restartAdvertising() { BLE.startAdvertising(); }
#else
class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { linked = true; }
  void onDisconnect(BLEServer *) override { linked = false; }
};
class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override { queueIncoming(String(c->getValue().c_str())); }
};
void setupBle() {
  BLEDevice::init(BLE_NAME);
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  BLEService *svc = server->createService(NUS_SERVICE);
  txChar = svc->createCharacteristic(NUS_TX, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(
      NUS_RX, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCallbacks());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(NUS_SERVICE);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
}
void restartAdvertising() { BLEDevice::startAdvertising(); }
#endif

// ---------------- Start and loop ----------------
void setup() {
  Serial.begin(115200);
  // Direction pins LOW first, so the rover can't move at power-on.
  for (int p : {PIN_IN1, PIN_IN2, PIN_IN3, PIN_IN4}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  for (int p : {PIN_ENA, PIN_ENB}) { analogWrite(p, 0); analogWriteFrequency(p, PWM_HZ); }
  pinMode(PIN_LED, OUTPUT);
  stopWheels();
  loadSetup();
  startArm();
  if (!armReady) Serial.println("The servo pins could not be started. Check PIN_SERVO.");
  setupBle();
  Serial.println(String("Ready. Advertising as ") + BLE_NAME);
}

void loop() {
  // 1. Commands from the website, or from the Serial Monitor for bench tests
  static char text[sizeof(rxBuffer) + 1];
  portENTER_CRITICAL(&rxMux);
  const size_t got = rxLen;
  memcpy(text, rxBuffer, got);
  rxLen = 0;
  portEXIT_CRITICAL(&rxMux);
  if (got) { text[got] = 0; handleText(text); }
  static char typed[64];
  static size_t typedLen = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') { typed[typedLen] = 0; typedLen = 0; handleText(typed); }
    else if (typedLen < sizeof(typed) - 1) typed[typedLen++] = c;
  }

  // 2. Timed drives
  if (current != M_STOP && moveFor && millis() - moveStarted >= moveFor) { stopWheels(); notify("DONE"); }

  // 3. Website closed or frozen: stop rather than drive on
  if (heartbeatSeen && (current != M_STOP || armMoving) && millis() - lastHeard > SILENCE_MS) {
    stopWheels(); holdArm();
    notify("TIMEOUT");
  }

  // 4. Bluetooth link
  if (linked && !wasLinked) { wasLinked = true; armChanged = true; digitalWrite(PIN_LED, HIGH); }
  if (!linked && wasLinked) {
    wasLinked = heartbeatSeen = false;
    stopWheels(); holdArm();
    digitalWrite(PIN_LED, LOW);
    delay(300);
    restartAdvertising();
  }

  // 5. Arm
  updateArm();
  reportArm();

  // 6. Wheel status
  static Move reported = M_STOP;
  static uint32_t lastStat = 0;
  if (linked && (current != reported || millis() - lastStat >= 500)) {
    lastStat = millis();
    reported = current;
    notify(String("STAT ") + MOVE_NAMES[current] + " " + String(speedPercent));
  }
  delay(1);
}
