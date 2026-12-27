package tender

import com.asystemofcells.docket.Dockets
import com.asystemofcells.docket.ItemKind
import com.asystemofcells.form.Values
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URLDecoder
import java.nio.file.Path
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * The app's screens, for a browser on this computer alone. It listens on the loopback address, and every call needs
 * [key], which is new each time the app starts, so that no other site or person on the network can reach the records.
 */
class Server(private val desk: Desk, port: Int = 0, private val openFolder: (Path) -> Unit = {}) {
    private val key = ByteArray(24).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }
    private val http = HttpServer.create(InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 0)
    private val port get() = http.address.port

    /** The page to open. The key stands after the #, which a browser never sends anywhere. */
    val address: String get() = "http://127.0.0.1:$port/#$key"

    fun start(): Server {
        http.executor = Executors.newSingleThreadExecutor { Thread(it, "server").apply { isDaemon = false } }
        http.createContext("/") { exchange -> exchange.use(::answer) }
        http.start()
        return this
    }

    fun stop() = http.stop(0)

    private fun answer(exchange: HttpExchange) {
        val host = exchange.requestHeaders.getFirst("Host")
        val path = exchange.requestURI.path
        when {
            // Another site's name pointed at this computer is not this app.
            host != "127.0.0.1:$port" && host != "localhost:$port" -> send(exchange, 403, "text/plain", "Not here.".toByteArray())
            !path.startsWith("/api/") -> page(exchange, path)
            !same(exchange.requestHeaders.getFirst("X-Key")) -> send(exchange, 403, "application/json", say("This page is from an earlier run. Open the app again."))
            else -> {
                val (code, body) = try {
                    200 to state(call(exchange, path.removePrefix("/api/")))
                } catch (e: Refused) {
                    400 to say(e.message)
                } catch (e: Exception) {
                    System.err.println("${e.javaClass.simpleName} in $path")
                    500 to say("That didn't work, and nothing was changed.")
                }
                send(exchange, code, "application/json", body)
            }
        }
    }

    private fun same(given: String?) = given != null && MessageDigest.isEqual(given.toByteArray(), key.toByteArray())

    private fun page(exchange: HttpExchange, path: String) {
        val (name, type) = when (path) {
            "/" -> "index.html" to "text/html; charset=utf-8"
            "/app.css" -> "app.css" to "text/css; charset=utf-8"
            "/app.svg" -> "app.svg" to "image/svg+xml"
            "/app.js" -> "app.js" to "text/javascript; charset=utf-8"
            else -> return send(exchange, 404, "text/plain", "Not here.".toByteArray())
        }
        send(exchange, 200, type, javaClass.getResourceAsStream("/ui/$name")!!.use { it.readBytes() })
    }

    private fun send(exchange: HttpExchange, code: Int, type: String, body: ByteArray) {
        exchange.responseHeaders.apply {
            set("Content-Type", type)
            set("Cache-Control", "no-store")
            set("X-Content-Type-Options", "nosniff")
            set("Referrer-Policy", "no-referrer")
            // The page may load from this app and nowhere else.
            set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
        }
        exchange.sendResponseHeaders(code, body.size.toLong())
        exchange.responseBody.write(body)
    }

    /** Does what the page asked, and gives a few words to show, or null. */
    private fun call(exchange: HttpExchange, name: String): String? {
        if (name == "state") return null
        if (exchange.requestMethod != "POST") throw Refused("That isn't a change.")
        val bytes = exchange.requestBody.readNBytes(MOST + 1)
        if (bytes.size > MOST) throw Refused("That file is over 50 MB.")
        val query = exchange.requestURI.rawQuery.orEmpty().split('&').filter { '=' in it }
            .associate { it.substringBefore('=') to URLDecoder.decode(it.substringAfter('='), Charsets.UTF_8) }
        fun asked(what: String) = query[what] ?: throw Refused("$what is missing")
        if (name == "tender-file") return desk.take(Intake.file(asked("name"), bytes))
        if (name == "paper") {
            val file = desk.store.keep(asked("name"), bytes)
            desk.addPaper(asked("kind"), asked("title"), file, asked("until"))
            return "Paper added"
        }
        if (name == "attach") {
            desk.attach(asked("key"), asked("item"), desk.store.keep(asked("name"), bytes))
            return "File added"
        }
        val o = Json.parseToJsonElement(String(bytes, Charsets.UTF_8)).jsonObject
        fun s(k: String) = o.text(k).orEmpty()
        when (name) {
            "tender-text" -> return desk.take(Intake.text(s("text"), "pasted text"))
            "tender" -> desk.save(o.text("key"), s("title"), s("reference"), s("issuer"), s("place"), s("value"), s("closes"))
            "hide" -> desk.hide(s("key"), s("on") == "true")
            "rule" -> desk.setRule(
                Shape.rule(JsonObject(o + mapOf("from" to amount(s("from")), "upTo" to amount(s("upTo")), "name" to JsonPrimitive("What you bid for")))),
            )
            "company" -> { desk.saveCompany(o.mapValues { it.value.jsonPrimitive.content }); return "Saved" }
            "drop-paper" -> desk.dropPaper(s("file"))
            "start" -> desk.start(s("key"))
            "needed" -> desk.setNeeded(s("key"), s("item"), s("on") == "true")
            "checked" -> desk.setChecked(s("key"), s("item"), s("on") == "true")
            "own" -> desk.addOwn(s("key"), s("title"))
            "drop-own" -> desk.dropOwn(s("key"), s("title"))
            "detach" -> desk.detach(s("key"), s("item"))
            "export" -> {
                val folder = Export(desk).write(s("key"))
                runCatching { openFolder(folder) }
                return "Saved in ${desk.store.home.fileName}, dockets, ${folder.fileName}"
            }
            else -> throw Refused("The app doesn't know \"$name\".")
        }
        return null
    }

    private fun amount(text: String) = if (text.isBlank()) JsonNull else JsonPrimitive(Values.money(text) ?: throw Refused("A value should be an amount in rupees, like 12 lakh."))

    private fun say(words: String) = buildJsonObject { put("say", JsonPrimitive(words)) }.toString().toByteArray()

    /** Everything the page shows. */
    internal fun state(words: String?): ByteArray = buildJsonObject {
        put("say", Shape.text(words))
        put("today", Shape.text(desk.today))
        val company = desk.company()
        put("company", JsonArray(COMPANY.fields.map { f ->
            buildJsonObject {
                put("id", Shape.text(f.id)); put("label", Shape.text(f.label)); put("type", Shape.text(f.type)); put("group", Shape.text(f.group))
                put("required", JsonPrimitive(f.required)); put("choices", Shape.texts(f.choices)); put("value", Shape.text(company.answer(f.id)?.value.orEmpty()))
            }
        }))
        put("companyMissing", Shape.texts(company.missing.map { it.label }))
        put("paperKinds", JsonArray(Dockets.INDIA_SERVICES.items.filter { it.kind == ItemKind.PAPER }.map { buildJsonObject { put("kind", Shape.text(it.paper)); put("title", Shape.text(it.title)) } }))
        put("papers", JsonArray(desk.records.papers.map { p ->
            buildJsonObject {
                put("kind", Shape.text(p.kind)); put("title", Shape.text(p.title)); put("file", Shape.text(p.file)); put("validUntil", Shape.text(p.validUntil))
                put("over", JsonPrimitive(p.validUntil?.let { it < desk.today } ?: false))
            }
        }))
        put("rule", Shape.write(desk.records).getValue("rule"))
        put("tenders", JsonArray(desk.records.tenders.sortedWith(compareBy(nullsLast()) { it.notice.closes }).map(::tender)))
    }.toString().toByteArray()

    private fun tender(t: Tender) = buildJsonObject {
        val n = t.notice
        put("key", Shape.text(n.key)); put("title", Shape.text(n.title)); put("reference", Shape.text(n.reference)); put("issuer", Shape.text(n.issuer))
        put("place", Shape.text(n.place)); put("category", Shape.text(n.category)); put("value", Shape.text(n.value?.toPlainString())); put("closes", Shape.text(n.closes))
        put("closesSaid", Shape.text(n.closes?.let(Export::say))); put("daysLeft", desk.daysLeft(t)?.let(::JsonPrimitive) ?: JsonNull)
        put("seenIn", Shape.text(n.seenIn)); put("hidden", JsonPrimitive(t.hidden))
        put("changes", JsonArray(t.changes.map { buildJsonObject { put("what", Shape.text(it.what)); put("before", Shape.text(it.before)); put("after", Shape.text(it.after)) } }))
        val fit = desk.fit(t)
        put("fits", JsonPrimitive(fit.fits)); put("because", Shape.texts(fit.because)); put("against", Shape.texts(fit.against)); put("unknown", Shape.texts(fit.unknown))
        val status = desk.status(t)
        if (status == null) put("docket", JsonNull) else put("docket", buildJsonObject {
            put("blocking", JsonPrimitive(status.blocking.size)); put("theirs", JsonPrimitive(status.forTheBidder.size))
            put("items", JsonArray(status.items.map { s ->
                buildJsonObject {
                    put("id", Shape.text(s.item.id)); put("title", Shape.text(s.item.title)); put("cover", Shape.text(s.item.cover)); put("kind", Shape.text(s.item.kind))
                    put("state", Shape.text(s.state)); put("onlyIf", Shape.text(s.item.onlyIf)); put("file", Shape.text(t.docket!!.files[s.item.id] ?: s.paper?.file))
                    put("own", JsonPrimitive(s.item.title in t.docket.own))
                }
            }))
        })
    }

    private companion object {
        const val MOST = 50 * 1024 * 1024
    }
}
