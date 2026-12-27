package tender

import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/** The app's folder on this computer: records.json, the papers people add, and earlier copies of the records. */
class Store(val home: Path, private val now: () -> Instant = Instant::now) {
    private val file = home.resolve("records.json")
    private val earlier = home.resolve("earlier")
    private val files = home.resolve("files")
    private val json = Json { prettyPrint = true }

    var records: Records
        private set

    init {
        Files.createDirectories(files)
        Files.createDirectories(earlier)
        records = if (Files.exists(file)) Shape.read(json.parseToJsonElement(Files.readString(file)).jsonObject) else Records()
    }

    /** Changes the records and saves them. The copy they replace is kept in "earlier", so a person can go back. */
    @Synchronized
    fun change(how: (Records) -> Records): Records {
        val next = how(records)
        if (next == records) return records
        val fresh = home.resolve("records.json.new")
        Files.writeString(fresh, json.encodeToString(JsonObject.serializer(), Shape.write(next)))
        if (Files.exists(file)) Files.copy(file, earlier.resolve("records-${STAMP.format(now())}.json"), StandardCopyOption.REPLACE_EXISTING)
        Files.move(fresh, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        records = next
        return next
    }

    /** Keeps a file, and gives the name it is kept under. It never replaces another. */
    @Synchronized
    fun keep(name: String, bytes: ByteArray): String {
        val safe = safeName(name)
        val dot = safe.lastIndexOf('.').takeIf { it > 0 } ?: safe.length
        val free = generateSequence(1) { it + 1 }.map { if (it == 1) safe else "${safe.take(dot)} ($it)${safe.drop(dot)}" }.first { !Files.exists(files.resolve(it)) }
        Files.write(files.resolve(free), bytes, StandardOpenOption.CREATE_NEW)
        return free
    }

    /** The path of a kept file, or null for a name this store never gave. */
    fun kept(name: String): Path? = files.resolve(safeName(name)).takeIf { safeName(name) == name && Files.isRegularFile(it) }

    companion object {
        private val STAMP = DateTimeFormatter.ofPattern("uuuu-MM-dd HH-mm-ss-SSS").withZone(ZoneOffset.UTC)

        /** A name that every system can store, with no folder in it. */
        fun safeName(name: String): String {
            val plain = name.substringAfterLast('/').substringAfterLast('\\')
                .map { if (it.isISOControl() || it in "<>:\"|?*") '_' else it }.joinToString("").trim(' ', '.')
            val dot = plain.lastIndexOf('.').takeIf { it > 0 && plain.length - it <= 6 } ?: plain.length
            return (plain.take(dot).take(80).trim() + plain.drop(dot)).ifEmpty { "file" }
        }
    }
}
