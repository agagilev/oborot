// =====================================================================
//  Хаб «Оборота» на ESP32.
//  Что делает: раздаёт страницы, держит WebSocket, пересылает действия
//  игроков ведущему (телевизору), рассылает всем состояние партии и
//  сохраняет его во флеш, чтобы партия пережила перезагрузку.
//  Правила игры здесь НЕ считаются — их считает ведущий (браузер ТВ).
//
//  Протокол (JSON-текст по /ws):
//   устройство → хаб
//     {"t":"hello","role":"host|player|view","key":"<id устройства>","name":"Андрей"}
//     {"t":"claim"}                       стать ведущим, если ведущего нет
//     {"t":"act","rid":17,"d":{...}}       действие игрока → ведущему
//     {"t":"state","d":{...}}              (только ведущий) новое состояние → всем
//     {"t":"to","key":"<id>","d":{...}}    (только ведущий) личное сообщение
//     {"t":"reset"}                        (только ведущий) новая партия
//     {"t":"ping","ts":123}
//   хаб → устройство
//     {"t":"welcome","role":"host|player|view","seq":N}
//     {"t":"state","seq":N,"d":{...}}      после каждого хода и при подключении
//     {"t":"restore","seq":N,"d":{...}}    новому ведущему: продолжить партию
//     {"t":"act","from":"<id>","name":"..","rid":17,"d":{...}}   ведущему
//     {"t":"msg","d":{...}}                личное сообщение от ведущего
//     {"t":"roster","host":true,"list":[{"role":..,"name":..,"key":..}]}
//     {"t":"err","rid":17,"msg":"..."}
//     {"t":"pong","ts":123}
// =====================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <ArduinoJson.h>
#include <map>
#include <string>
#include "config.h"
#ifndef WS_MAX_CLIENTS
#define WS_MAX_CLIENTS 12   // у библиотеки по умолчанию 8: девятое устройство выбивало самое старое раз в секунду
#endif

static const size_t MAX_MSG = 32 * 1024;   // защита памяти: больше — разрываем соединение

AsyncWebServer server(80);
AsyncWebSocket ws("/ws");

struct Peer { String role, name, key; bool behind = false; };   // behind — пропустил состояние, ждёт свежее
static std::map<uint32_t, Peer> peers;          // id соединения → кто это
static std::map<uint32_t, std::string> rx;       // сборка сообщений, пришедших кусками
static uint32_t hostConn = 0;                    // id соединения ведущего, 0 — нет
static String gameState;                         // последнее состояние партии (JSON)
static uint32_t seq = 0;                         // номер состояния
static bool dirty = false;
static uint32_t lastSave = 0;
static bool apMode = false;
static SemaphoreHandle_t mtx;                    // общий доступ из задачи сети и из loop()

// счётчики для диагностики
static volatile uint32_t cIn = 0, cOut = 0, cConn = 0, cDisc = 0, cBig = 0, cBad = 0, cSlow = 0, cFull = 0, cOom = 0;

// Рекурсивный: событие «отключился» библиотека может вызвать прямо изнутри нашей же отправки —
// обычный мьютекс в этот момент запирал сам себя, и сеть хаба вставала.
struct Lock { Lock() { xSemaphoreTakeRecursive(mtx, portMAX_DELAY); } ~Lock() { xSemaphoreGiveRecursive(mtx); } };
static volatile bool rosterDirty = false;        // список изменился при отключении — разошлём из сетевой задачи
#define CLIENT_QUEUE_MAX 8                       // столько неотправленных сообщений — и устройство переподключаем
// Состояние партии — снимок целиком, каждое следующее заменяет предыдущее. Поэтому устройству
// никогда не нужно больше одного в пути: пока прошлое не ушло, новое не ставим, а отдадим самое
// свежее, когда освободится. Иначе медленный телефон копит очередь, память кончается, и в
// библиотеках Wi-Fi/TCP при нехватке памяти начинаются сбои (видели и abort, и порчу памяти).
#define LOW_HEAP 90000                           // меньше свободной памяти — состояния не рассылаем вовсе, ждём

// ---------- отправка ----------
static bool pushTo(AsyncWebSocketClient* c, const AsyncWebSocketSharedBuffer& b) {
  if (!c || c->status() != WS_CONNECTED) return false;
  if (c->queueLen() >= CLIENT_QUEUE_MAX) {   // устройство не успевает: мягко закрываем, оно переподключится
    c->close(1013, "slow"); cSlow++;           // (мягко = кадр закрытия в очередь, без обрыва TCP посреди рассылки)
    return false;
  }
  if (c->text(b)) { cOut++; return true; }
  return false;
}
static AsyncWebSocketSharedBuffer toBuf(const String& s) {
  return std::make_shared<std::vector<uint8_t>>((const uint8_t*)s.c_str(), (const uint8_t*)s.c_str() + s.length());
}
static void sendTo(AsyncWebSocketClient* c, const String& s) { pushTo(c, toBuf(s)); }
// Рассылка всем: по снимку номеров, а не по живому списку библиотеки — если кто-то отвалится
// посреди рассылки, список не рушится под ногами. Буфер один на всех.
static void sendAll(const String& s) {
  auto b = toBuf(s);
  std::vector<uint32_t> ids; ids.reserve(peers.size());
  for (auto& kv : peers) ids.push_back(kv.first);
  for (uint32_t id : ids) pushTo(ws.client(id), b);
}
// Состояние партии — «последнее побеждает». Медленный телефон не копит пачку старых состояний
// (это и съедало память до сбоя), а получает самое свежее, как только освободится.
static uint32_t cSkip = 0;
static void sendState(const String& s) {
  if (ESP.getFreeHeap() < LOW_HEAP) {            // память на исходе: всех помечаем отставшими, догонят позже
    for (auto& kv : peers) kv.second.behind = true;
    cSkip++; return;
  }
  auto b = toBuf(s);
  for (auto& kv : peers) {
    AsyncWebSocketClient* c = ws.client(kv.first);
    if (!c) continue;
    if (c->queueLen() > 0) { kv.second.behind = true; cSkip++; continue; }
    kv.second.behind = false;
    pushTo(c, b);
  }
}

static String stateMsg(const char* type) {
  String s; s.reserve(gameState.length() + 48);
  s += "{\"t\":\""; s += type; s += "\",\"seq\":"; s += seq; s += ",\"d\":";
  s += gameState.length() ? gameState : String("null");
  s += "}";
  return s;
}

static void sendRoster() {
  JsonDocument d;
  d["t"] = "roster"; d["host"] = hostConn != 0;
  JsonArray a = d["list"].to<JsonArray>();
  for (auto& kv : peers) { JsonObject o = a.add<JsonObject>(); o["role"] = kv.second.role; o["name"] = kv.second.name; o["key"] = kv.second.key; }
  String s; serializeJson(d, s); sendAll(s);
}

static void reply(AsyncWebSocketClient* c, JsonDocument& d) { String s; serializeJson(d, s); sendTo(c, s); }
static void error(AsyncWebSocketClient* c, int rid, const char* msg) {
  JsonDocument d; d["t"] = "err"; if (rid) d["rid"] = rid; d["msg"] = msg; reply(c, d);
}

static void makeHost(AsyncWebSocketClient* c) {
  hostConn = c->id(); peers[c->id()].role = "host";
  sendTo(c, stateMsg("restore"));     // новый ведущий продолжает партию с сохранённого места
}

// ---------- разбор входящего ----------
static void handle(AsyncWebSocketClient* c, const std::string& raw) {
  cIn++;
  JsonDocument doc;
  if (deserializeJson(doc, raw)) { cBad++; return; }
  const char* t = doc["t"] | "";
  Lock lock;
  if (rosterDirty) { rosterDirty = false; sendRoster(); }   // пинги идут от всех раз в 2 с — список обновится быстро
  {                                                         // отставший догнал очередь — отдаём ему свежее состояние
    auto it = peers.find(c->id());
    if (it != peers.end() && it->second.behind && c->queueLen() == 0 && gameState.length() && ESP.getFreeHeap() >= LOW_HEAP) {
      it->second.behind = false; sendTo(c, stateMsg("state"));
    }
  }

  if (!strcmp(t, "ping")) { JsonDocument d; d["t"] = "pong"; d["ts"] = doc["ts"]; reply(c, d); return; }

  if (!strcmp(t, "hello")) {
    Peer& p = peers[c->id()];
    p.key = (const char*)(doc["key"] | ""); p.name = (const char*)(doc["name"] | "");
    String want = (const char*)(doc["role"] | "player");
    p.role = want == "host" ? "view" : want;
    JsonDocument w; w["t"] = "welcome";
    if (want == "host" && hostConn == 0) { w["role"] = "host"; w["seq"] = seq; reply(c, w); makeHost(c); }
    else { w["role"] = p.role; w["seq"] = seq; if (want == "host") w["hostBusy"] = true; reply(c, w); if (gameState.length()) sendTo(c, stateMsg("state")); }
    sendRoster();
    return;
  }

  // любой: прислать мне полное состояние (телефон потерял цепочку изменений)
  if (!strcmp(t, "sync")) { if (gameState.length()) sendTo(c, stateMsg("state")); return; }

  if (!strcmp(t, "claim")) {
    if (hostConn == 0) { makeHost(c); sendRoster(); } else error(c, 0, "Ведущий уже есть");
    return;
  }

  if (!strcmp(t, "act")) {
    int rid = doc["rid"] | 0;
    if (hostConn == 0) { error(c, rid, "Нет ведущего: откройте игру на телевизоре или нажмите «Стать ведущим»"); return; }
    AsyncWebSocketClient* h = ws.client(hostConn);
    if (!h) { error(c, rid, "Ведущий недоступен"); return; }
    Peer& p = peers[c->id()];
    doc["from"] = p.key; doc["name"] = p.name;
    String s; serializeJson(doc, s); sendTo(h, s);
    return;
  }

  // дальше — только ведущий
  if (c->id() != hostConn) { error(c, doc["rid"] | 0, "Только ведущий"); return; }

  if (!strcmp(t, "state")) {
    const bool quiet = doc["q"] | 0;      // q — «тихо»: только сохранить, телефонам уйдут изменения (cast)
    gameState = String(); gameState.reserve(measureJson(doc["d"]) + 1);   // одна выделка нужного размера
    serializeJson(doc["d"], gameState);
    doc.clear();                                                          // разобранное сообщение больше не нужно
    seq++; dirty = true;
    if (!quiet) sendState(stateMsg("state"));
    return;
  }
  // изменения после хода — всем, кроме ведущего. Их нельзя пропускать: цепочка порвётся,
  // поэтому без «последнее побеждает»; отставшего хаб мягко переподключит, и он возьмёт полное состояние.
  if (!strcmp(t, "cast")) {
    String s; s.reserve(measureJson(doc["d"]) + 24);
    s += "{\"t\":\"delta\",\"d\":"; serializeJson(doc["d"], s); s += "}";
    doc.clear();
    auto b = toBuf(s);
    std::vector<uint32_t> ids; ids.reserve(peers.size());
    for (auto& kv : peers) if (kv.first != hostConn) ids.push_back(kv.first);
    for (uint32_t id : ids) pushTo(ws.client(id), b);
    return;
  }
  if (!strcmp(t, "to")) {
    String key = (const char*)(doc["key"] | "");
    JsonDocument m; m["t"] = "msg"; m["d"] = doc["d"];
    String s; serializeJson(m, s);
    for (auto& kv : peers) if (kv.second.key == key) sendTo(ws.client(kv.first), s);
    return;
  }
  if (!strcmp(t, "reset")) { gameState = ""; seq = 0; dirty = true; sendState(stateMsg("state")); return; }
}

static void onWs(AsyncWebSocket*, AsyncWebSocketClient* c, AwsEventType type, void* arg, uint8_t* data, size_t len) {
  if (type == WS_EVT_CONNECT) {
    cConn++;
    if (ws.count() > WS_MAX_CLIENTS) { cFull++; c->close(1013, "full"); return; }   // лишнего не пускаем, старых не выбиваем
    c->setCloseClientOnQueueFull(false);   // переполнение решаем сами (pushTo), без обрыва TCP изнутри библиотеки
    Lock l; { Peer p; p.role = "player"; peers[c->id()] = p; } return; }
  if (type == WS_EVT_DISCONNECT) {
    cDisc++;
    Lock l;
    peers.erase(c->id()); rx.erase(c->id());
    if (c->id() == hostConn) { hostConn = 0; }
    rosterDirty = true;                    // разошлём со следующим входящим сообщением, не изнутри библиотеки
    return;
  }
  if (type != WS_EVT_DATA) return;
  AwsFrameInfo* info = (AwsFrameInfo*)arg;
  if (info->opcode == WS_BINARY) return;
  if (info->len > MAX_MSG) { cBig++; c->close(1009, "too big"); return; }
  std::string* buf;
  { Lock l; buf = &rx[c->id()]; }
  try {
    if (info->index == 0 && info->num == 0) { buf->clear(); buf->reserve(info->len); }   // одна выделка вместо нескольких
    buf->append((const char*)data, len);
  } catch (...) {                         // памяти не хватило: теряем одно сообщение, а не весь хаб
    cOom++; buf->clear(); std::string().swap(*buf); c->close(1011, "no memory"); return;
  }
  if (info->final && info->index + len == info->len) {   // сообщение собрано целиком
    std::string msg; msg.swap(*buf);
    handle(c, msg);
  }
}

// ---------- сохранение партии во флеш ----------
static void saveGame() {
  String copy; uint32_t s;
  { Lock l; if (!dirty) return; copy = gameState; s = seq; dirty = false; }
  File f = LittleFS.open("/game.tmp", "w");
  if (!f) return;
  f.printf("{\"seq\":%u,\"d\":", s); f.print(copy.length() ? copy : String("null")); f.print("}");
  f.close();
  LittleFS.remove("/game.json"); LittleFS.rename("/game.tmp", "/game.json");   // атомарная замена: не испортить при сбое питания
}
static void loadGame() {
  if (!LittleFS.exists("/game.json")) { Serial.println("Сохранённой партии нет — начинаем с чистого листа"); return; }
  File f = LittleFS.open("/game.json", "r");
  if (!f) return;
  JsonDocument d;
  if (!deserializeJson(d, f)) { seq = d["seq"] | 0; if (!d["d"].isNull()) serializeJson(d["d"], gameState); }
  f.close();
  Serial.printf("Загружена сохранённая партия: состояние №%u, %u байт\n", seq, gameState.length());
}

// ---------- сеть ----------
static void startWifi() {
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(HOSTNAME);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.printf("Подключаюсь к сети «%s»", WIFI_SSID);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < WIFI_WAIT_MS) { delay(300); Serial.print('.'); }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("Готово. Адрес игры: http://%s/  (или http://%s.local/)\n", WiFi.localIP().toString().c_str(), HOSTNAME);
  } else {
    apMode = true;
    WiFi.disconnect(true); WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASS, AP_CHANNEL, 0, AP_MAX_CLIENTS);
    Serial.printf("Домашняя сеть недоступна — своя точка доступа «%s», пароль «%s». Адрес: http://%s/\n", AP_SSID, AP_PASS, WiFi.softAPIP().toString().c_str());
  }
  WiFi.setSleep(false);               // без энергосбережения: меньше задержек и разрывов
  if (MDNS.begin(HOSTNAME)) MDNS.addService("http", "tcp", 80);
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== Хаб «Оборот» ===");
  {
    const char* why[] = {"неизвестно", "включение питания", "внешний сброс", "программный перезапуск", "СБОЙ ПРОГРАММЫ (паника)",
                         "СТОРОЖЕВОЙ ТАЙМЕР (прерывание)", "СТОРОЖЕВОЙ ТАЙМЕР (задача)", "СТОРОЖЕВОЙ ТАЙМЕР", "выход из сна", "ПРОСАДКА ПИТАНИЯ", "SDIO"};
    int r = (int)esp_reset_reason();
    Serial.printf("Причина запуска: %s\n", (r >= 0 && r < 11) ? why[r] : "?");
  }
  mtx = xSemaphoreCreateRecursiveMutex();
  if (!LittleFS.begin(true)) Serial.println("LittleFS не смонтирована — страницы не будут доступны");
  loadGame();
  startWifi();

  ws.onEvent(onWs);
  server.addHandler(&ws);
  server.on("/diag", HTTP_GET, [](AsyncWebServerRequest* r) {
    JsonDocument d;
    { Lock l; d["clients"] = ws.count(); d["host"] = hostConn != 0; d["seq"] = seq; d["stateBytes"] = gameState.length(); }
    d["heap"] = ESP.getFreeHeap(); d["minHeap"] = ESP.getMinFreeHeap(); d["maxBlock"] = ESP.getMaxAllocHeap();
    d["rssi"] = apMode ? 0 : WiFi.RSSI(); d["ap"] = apMode; d["stations"] = apMode ? WiFi.softAPgetStationNum() : -1;
    d["in"] = cIn; d["out"] = cOut; d["connects"] = cConn; d["disconnects"] = cDisc; d["tooBig"] = cBig; d["slow"] = cSlow; d["full"] = cFull; d["skip"] = cSkip; d["oom"] = cOom; d["badJson"] = cBad;
    d["uptime"] = millis() / 1000;
    String s; serializeJson(d, s); r->send(200, "application/json", s);
  });
  server.on("/state.json", HTTP_GET, [](AsyncWebServerRequest* r) {
    String s; { Lock l; s = stateMsg("state"); } r->send(200, "application/json", s);
  });
  // страницы из LittleFS; если рядом лежит .gz — отдаётся сжатый файл
  server.serveStatic("/", LittleFS, "/").setDefaultFile("index.html").setCacheControl("no-cache");   // после перезаливки страниц телефоны сразу берут новые
  server.onNotFound([](AsyncWebServerRequest* r) { r->send(404, "text/plain", "Нет такой страницы"); });
  server.begin();
}

void loop() {
  static uint32_t tDiag = 0, pIn = 0, pOut = 0;
  uint32_t now = millis();
  if (now - tDiag >= 1000) {
    tDiag = now;
    ws.cleanupClients(WS_MAX_CLIENTS + 4); // только убрать отвалившиеся; лимит держим при подключении
    // строки «>имя:значение» Teleplot рисует графиками
    Serial.printf(">clients:%u\n>heap:%u\n>minHeap:%u\n>maxBlock:%u\n>in_s:%u\n>out_s:%u\n",
                  ws.count(), ESP.getFreeHeap(), ESP.getMinFreeHeap(), ESP.getMaxAllocHeap(), cIn - pIn, cOut - pOut);
    // накопительные счётчики: сколько раз хаб сам закрыл связь
    Serial.printf(">disc:%u\n>slow:%u\n>full:%u\n>skip:%u\n>oom:%u\n", cDisc, cSlow, cFull, cSkip, cOom);
    if (apMode) Serial.printf(">stations:%d\n", WiFi.softAPgetStationNum());
    else Serial.printf(">rssi:%d\n", WiFi.RSSI());
    pIn = cIn; pOut = cOut;
  }
  if (now - lastSave >= SAVE_EVERY_MS) { lastSave = now; saveGame(); }
  delay(5);
}
