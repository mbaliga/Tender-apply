package tender

import com.asystemofcells.docket.State
import com.asystemofcells.docket.WatchRule
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.Path
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.io.path.name
import kotlin.io.path.readText
import org.apache.pdfbox.pdmodel.PDDocument
import org.apache.pdfbox.pdmodel.PDPage
import org.apache.pdfbox.pdmodel.PDPageContentStream
import org.apache.pdfbox.pdmodel.font.PDType1Font
import org.apache.pdfbox.pdmodel.font.Standard14Fonts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Every company, tender and number here is made up. */
class AppTest {
    @get:Rule val folder = TemporaryFolder()
    private val home: Path get() = folder.root.toPath().resolve("home")
    private val today = LocalDate.of(2026, 12, 27)
    private fun desk() = Desk(Store(home)) { today }

    private val alert = """
        Tender ID: 2026_EXMP_000001_1
        Tender Title: Annual maintenance of street lighting
        Organisation: Example Municipal Corporation
        Location: Hyderabad
        Tender Value: 12,50,000
        Closing Date: 11-Jan-2027 06:00 PM
    """.trimIndent()
    private val key = "2026exmp0000011"

    private fun pdf(vararg lines: String): ByteArray = PDDocument().use { pdf ->
        val page = PDPage().also(pdf::addPage)
        PDPageContentStream(pdf, page).use { out ->
            out.setFont(PDType1Font(Standard14Fonts.FontName.HELVETICA), 11f)
            lines.forEachIndexed { i, line ->
                // A gap of two spaces or more is a new column.
                Regex("\\S+( \\S+)*").findAll(line).forEach { m ->
                    out.beginText(); out.newLineAtOffset(50f + m.range.first * 6f, 720f - i * 24f); out.showText(m.value); out.endText()
                }
            }
        }
        java.io.ByteArrayOutputStream().also(pdf::save).toByteArray()
    }

    @Test fun `a PDF notice is read from its table`() {
        val came = Intake.file("nit.pdf", pdf("NOTICE INVITING TENDER", "Tender ID              2026_EXMP_000002_1", "Tender Title           Supply of road signs", "Closing Date   05-Feb-2027 03:00 PM", "Location : Warangal"))
        val notice = came.notices.single()
        assertEquals("Supply of road signs", notice.title)
        assertEquals("2026_EXMP_000002_1", notice.reference)
        assertEquals(LocalDateTime.of(2027, 2, 5, 15, 0), notice.closes)
        assertEquals("Warangal", notice.place)
        assertEquals("nit.pdf, page 1", notice.seenIn)
    }

    @Test fun `a scan and an unknown file say so`() {
        assertTrue(Intake.file("scan.pdf", pdf()).problem!!.contains("scan"))
        assertTrue(Intake.file("a.zip", byteArrayOf(1)).problem!!.contains("isn't a PDF"))
        assertTrue(Intake.file("broken.pdf", "%PDF-nope".toByteArray()).problem!!.contains("can't be opened"))
    }

    @Test fun `an e-mail is read, plain or as a table`() {
        val head = "From: alerts@example.org\r\nSubject: Tender alert\r\nMIME-Version: 1.0\r\n"
        val plain = "${head}Content-Type: text/plain; charset=utf-8\r\n\r\n$alert"
        assertEquals("e-mail \"Tender alert\"", Intake.file("a.eml", plain.toByteArray()).notices.single().seenIn)
        val html = "${head}Content-Type: text/html; charset=utf-8\r\n\r\n<html><head><title>Title: no</title></head><body><table><tr><td><b>Tender ID</b></td><td>X-1</td></tr>" +
            "<tr><td>Tender Title:</td><td>Paint &amp; brushes</td></tr></table><a href='https://example.org'>Log in</a></body></html>"
        val notice = Intake.file("b.eml", html.toByteArray()).notices.single()
        assertEquals("Paint & brushes", notice.title)
        assertEquals("X-1", notice.reference)
    }

    @Test fun `records survive a restart, and the copy before is kept`() {
        val first = desk()
        assertEquals("1 new", first.take(Intake.text(alert, "a")))
        first.start(key)
        first.addOwn(key, "Site visit certificate")
        first.setRule(WatchRule("r", listOf("lighting"), minDaysLeft = 5))
        assertEquals(first.records, desk().records)
        assertTrue(Files.list(home.resolve("earlier")).use { it.count() } >= 1)
    }

    @Test fun `a corrigendum is shown, and brings back a tender put away`() {
        val desk = desk()
        desk.take(Intake.text(alert, "a"))
        desk.hide(key, true)
        assertEquals("Nothing new", desk.take(Intake.text(alert, "b")))
        assertTrue(desk.find(key).hidden)
        assertEquals("1 changed", desk.take(Intake.text(alert.replace("11-Jan", "18-Jan"), "c")))
        assertFalse(desk.find(key).hidden)
        assertEquals("Closing", desk.find(key).changes.single().what)
    }

    @Test fun `wrong company answers save nothing`() {
        val desk = desk()
        assertThrows(Refused::class.java) { desk.saveCompany(mapOf("name" to "Example Works", "pan" to "12")) }
        assertTrue(desk.records.company.isEmpty())
        desk.saveCompany(mapOf("name" to "Example Works", "pan" to "abcde1234f"))
        assertEquals("ABCDE1234F", desk.records.company["pan"])
        desk.saveCompany(mapOf("pan" to ""))
        assertEquals(setOf("name"), desk.records.company.keys)
    }

    @Test fun `a new file has to be checked again`() {
        val desk = desk()
        desk.take(Intake.text(alert, "a"))
        desk.start(key)
        assertThrows("a form with no file was checked", Refused::class.java) { desk.setChecked(key, "form-1.1", true) }
        desk.attach(key, "form-1.1", desk.store.keep("info.pdf", byteArrayOf(1)))
        desk.setChecked(key, "form-1.1", true)
        fun state() = desk.status(desk.find(key))!!.items.single { it.item.id == "form-1.1" }.state
        assertEquals(State.READY, state())
        desk.attach(key, "form-1.1", desk.store.keep("info.pdf", byteArrayOf(2)))
        assertEquals(State.TO_CHECK, state())
    }

    @Test fun `the docket folder keeps prices apart and never replaces another`() {
        val desk = desk()
        desk.take(Intake.text(alert, "a"))
        desk.start(key)
        desk.addPaper("pan", "PAN card", desk.store.keep("pan.pdf", byteArrayOf(1)), "")
        desk.addPaper("labour", "Labour licence", desk.store.keep("labour.pdf", byteArrayOf(2)), "2027-01-02")
        desk.attach(key, "boq", desk.store.keep("prices.xls", byteArrayOf(3)))
        val out = Export(desk).write(key)
        val files = Files.walk(out).use { all -> all.filter(Files::isRegularFile).map { out.relativize(it).toString().replace('\\', '/') }.toList() }
        assertEquals(listOf("4 Financial/The portal's price sheet (BOQ) - prices.xls"), files.filter { "prices" in it })
        assertTrue(files.toString(), "1 Eligibility/PAN card - pan.pdf" in files)
        val start = out.resolve("Start here.txt").readText()
        assertTrue(start, "This docket isn't complete." in start && "Closes: 11 January 2027, 6:00 PM" in start)
        assertTrue(start, start.substringAfter("Runs out before").substringBefore("Not filled").contains("Labour registration"))
        assertTrue("(2)" in Export(desk).write(key).name)
    }

    @Test fun `file names can't leave the folder`() {
        val store = Store(home)
        assertEquals("passwd", store.keep("../../etc/passwd", byteArrayOf(1)))
        assertEquals("passwd (2)", store.keep("..\\passwd", byteArrayOf(1)))
        assertNull(store.kept("../records.json"))
        assertEquals("file", Store.safeName("..."))
    }

    @Test fun `only this app's own page can reach the records`() {
        val server = Server(desk()).start()
        try {
            val http = HttpClient.newHttpClient()
            val base = server.address.substringBefore("/#")
            val key = server.address.substringAfter("#")
            fun ask(path: String, given: String?, body: String? = null) = http.send(
                HttpRequest.newBuilder(URI("$base$path")).apply { given?.let { header("X-Key", it) }; body?.let { POST(HttpRequest.BodyPublishers.ofString(it)) } }.build(),
                HttpResponse.BodyHandlers.ofString(),
            )
            assertEquals(200, ask("/", null).statusCode())
            assertEquals(404, ask("/records.json", null).statusCode())
            assertEquals(403, ask("/api/state", null).statusCode())
            assertEquals(403, ask("/api/state", "wrong").statusCode())
            assertEquals(200, ask("/api/state", key).statusCode())
            val typed = """{"title":"Paint","value":"2 lakh","closes":"2027-01-05T15:00"}"""
            assertTrue(ask("/api/tender", key, typed).body().contains("\"value\":\"200000\""))
            assertEquals("a change by a plain visit", 400, ask("/api/hide", key).statusCode())
            assertEquals(400, ask("/api/tender", key, """{"title":""}""").statusCode())
        } finally {
            server.stop()
        }
    }
}
