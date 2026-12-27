package tender

import com.asystemofcells.docket.NoticeReader
import com.asystemofcells.docket.Opportunity
import com.asystemofcells.docket.Part
import com.asystemofcells.form.Field
import com.asystemofcells.form.FormSpec
import com.asystemofcells.reading.AnswerReader
import com.asystemofcells.reading.Box
import com.asystemofcells.reading.Lines
import com.asystemofcells.reading.Page
import com.asystemofcells.reading.Reading
import com.asystemofcells.reading.Word
import java.io.ByteArrayInputStream
import org.apache.james.mime4j.dom.Entity
import org.apache.james.mime4j.dom.Message
import org.apache.james.mime4j.dom.Multipart
import org.apache.james.mime4j.dom.TextBody
import org.apache.james.mime4j.message.DefaultMessageBuilder
import org.apache.pdfbox.Loader
import org.apache.pdfbox.text.PDFTextStripper
import org.apache.pdfbox.text.TextPosition

/** What came in: the tenders found, or a sentence on why there are none. */
data class Came(val notices: List<Opportunity>, val problem: String? = null)

/** Reads what a person gives the app. It opens no link and fetches nothing. */
object Intake {
    private val reader = NoticeReader()

    fun text(text: String, from: String): Came = notices(reader.read(text, from))

    fun file(name: String, bytes: ByteArray): Came = when {
        bytes.size >= 5 && String(bytes, 0, 5, Charsets.US_ASCII) == "%PDF-" -> pdf(name, bytes)
        name.endsWith(".eml", ignoreCase = true) -> mail(name, bytes)
        name.endsWith(".txt", ignoreCase = true) -> text(String(bytes, Charsets.UTF_8), name)
        name.endsWith(".html", ignoreCase = true) || name.endsWith(".htm", ignoreCase = true) -> text(plain(String(bytes, Charsets.UTF_8)), name)
        else -> Came(emptyList(), "$name isn't a PDF, a saved e-mail, a web page or a text file.")
    }

    private fun notices(found: List<Opportunity>) =
        if (found.isEmpty()) Came(found, "I found no tender in it. Type it in instead.") else Came(found)

    private fun mail(name: String, bytes: ByteArray): Came {
        val message: Message = runCatching { DefaultMessageBuilder().parseMessage(ByteArrayInputStream(bytes)) }.getOrNull()
            ?: return Came(emptyList(), "$name can't be read as an e-mail.")
        val from = message.subject?.let { "e-mail \"$it\"" } ?: name
        // The plain part of an e-mail is easier to read well. The web part is for those that send no plain one.
        val bodies = bodies(message)
        val found = bodies.filter { !it.first }.flatMap { reader.read(it.second, from) }
            .ifEmpty { bodies.filter { it.first }.flatMap { reader.read(plain(it.second), from) } }
        return notices(found)
    }

    /** Every text part, and whether it is HTML. Attached files are left alone. */
    private fun bodies(entity: Entity): List<Pair<Boolean, String>> = when (val body = entity.body) {
        is Multipart -> body.bodyParts.flatMap(::bodies)
        is Message -> bodies(body)
        is TextBody -> if (entity.dispositionType == "attachment") emptyList() else listOf((entity.mimeType == "text/html") to body.reader.use { it.readText() })
        else -> emptyList()
    }

    /** A web page's words. A table's row becomes "first: second", which is how alerts set out their parts. */
    internal fun plain(html: String): String = html
        .replace(Regex("(?is)<(script|style|head)\\b.*?</\\1>"), " ")
        .replace(Regex("\\s+"), " ")
        .replace(Regex("(?i):?\\s*</t[dh]>\\s*<t[dh]\\b[^>]*>"), ": ")
        .replace(Regex("(?i)<br\\s*/?>|</(p|div|tr|li|h[1-6]|table)>"), "\n")
        .replace(Regex("<[^>]*>"), "")
        .replace("&nbsp;", " ").replace("&#8377;", "₹").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
        .lines().joinToString("\n") { it.trim() }

    /** The parts of a notice as a form, so that a PDF's labels are found by where they stand on the page. */
    private val NOTICE = FormSpec("notice", "Notice", NoticeReader.LABELS.map { (part, labels) -> Field(part.name, labels.first(), alsoCalled = labels.drop(1)) })

    private fun pdf(name: String, bytes: ByteArray): Came {
        val pages = runCatching { pdfPages(bytes) }.getOrElse { return Came(emptyList(), "$name can't be opened. It may be locked with a password.") }
        if (pages.all { it.lines.isEmpty() }) return Came(emptyList(), "$name is a scan with no text in it, and I can't read those yet. Type it in instead.")
        val found = AnswerReader.byLabel(Reading(name, pages.take(FRONT)), NOTICE)
        if (Part.TITLE.name !in found && Part.REFERENCE.name !in found) return notices(emptyList())
        val on = found.values.mapNotNull { it.evidence?.page }.distinct().sorted()
        val lines = found.entries.joinToString("\n") { (part, answer) -> "${NoticeReader.LABELS.getValue(Part.valueOf(part)).first()}: ${answer.value}" }
        return notices(reader.read(lines, "$name, page ${on.joinToString()}"))
    }

    /** A tender's own particulars stand in its first pages. Further in, the same words mean other things. */
    private const val FRONT = 5

    internal fun pdfPages(bytes: ByteArray): List<Page> = Loader.loadPDF(bytes).use { pdf ->
        (1..pdf.numberOfPages).map { number ->
            val box = pdf.getPage(number - 1).cropBox
            val words = mutableListOf<Word>()
            object : PDFTextStripper() {
                init {
                    sortByPosition = true
                    startPage = number
                    endPage = number
                }

                override fun writeString(text: String, positions: List<TextPosition>) {
                    val word = mutableListOf<TextPosition>()
                    fun close() {
                        if (word.isNotEmpty()) words += word(word, box.width, box.height)
                        word.clear()
                    }
                    positions.forEach { if (it.unicode.isBlank()) close() else word += it }
                    close()
                }
            }.getText(pdf)
            Page(number, Lines.of(words))
        }
    }

    private fun word(letters: List<TextPosition>, width: Float, height: Float): Word {
        fun share(value: Float, of: Float) = (value / of).coerceIn(0f, 1f)
        val left = letters.minOf { it.xDirAdj }
        val right = letters.maxOf { it.xDirAdj + it.widthDirAdj }
        val bottom = letters.maxOf { it.yDirAdj }
        val top = letters.minOf { it.yDirAdj - it.heightDir }
        return Word(letters.joinToString("") { it.unicode }, Box(share(left, width), share(top, height), share(right, width).coerceAtLeast(share(left, width)), share(bottom, height)))
    }
}
