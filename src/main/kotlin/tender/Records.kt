package tender

import com.asystemofcells.docket.Change
import com.asystemofcells.docket.Opportunity
import com.asystemofcells.docket.Paper
import com.asystemofcells.docket.WatchRule
import com.asystemofcells.form.Check
import com.asystemofcells.form.Field
import com.asystemofcells.form.FieldType
import com.asystemofcells.form.FormSpec
import java.math.BigDecimal
import java.time.LocalDate
import java.time.LocalDateTime
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** One tender's docket, as far as the person has got with it. [own] are items they added for this tender. */
data class Docket(
    val notNeeded: Set<String> = emptySet(),
    val checked: Set<String> = emptySet(),
    val files: Map<String, String> = emptyMap(),
    val own: List<String> = emptyList(),
)

/** A tender, what changed since it was first seen, and its docket once started. */
data class Tender(val notice: Opportunity, val changes: List<Change> = emptyList(), val docket: Docket? = null, val hidden: Boolean = false)

/** Everything the app keeps. */
data class Records(
    val company: Map<String, String> = emptyMap(),
    val papers: List<Paper> = emptyList(),
    val rule: WatchRule = WatchRule("What you bid for", minDaysLeft = 3),
    val tenders: List<Tender> = emptyList(),
)

/**
 * The company details that bid forms keep asking for. The words are general: a tender's own form comes first, and these
 * answers are carried into it.
 */
val COMPANY = FormSpec(
    "company", "Bidder information",
    listOf(
        Field("name", "Name of the company", required = true, group = "Company"),
        Field("kind", "Type of company", FieldType.CHOICE, group = "Company", choices = listOf("Proprietorship", "Partnership", "LLP", "Private limited", "Public limited", "Society or trust")),
        Field("started", "Date of incorporation", FieldType.DATE, group = "Company"),
        Field("address", "Registered address", required = true, group = "Company"),
        Field("pin", "PIN code", check = Check.PIN_CODE, group = "Company"),
        Field("pan", "PAN", required = true, check = Check.PAN, group = "Registrations"),
        Field("gstin", "GSTIN", required = true, check = Check.GSTIN, group = "Registrations"),
        Field("epf", "EPF number", group = "Registrations"),
        Field("esi", "ESI number", group = "Registrations"),
        Field("udyam", "Udyam number", check = Check.UDYAM, group = "Registrations"),
        Field("contact", "Contact person", required = true, group = "Contact"),
        Field("role", "Their role", group = "Contact"),
        Field("email", "Email", FieldType.EMAIL, required = true, group = "Contact"),
        Field("phone", "Phone", FieldType.PHONE, required = true, group = "Contact"),
    ),
)

/** Records as JSON, by hand, so that the shape on disk is plain to see and never shifts with a class name. */
object Shape {
    fun write(records: Records): JsonObject = buildJsonObject {
        put("version", JsonPrimitive(1))
        put("company", strings(records.company))
        put("papers", JsonArray(records.papers.map(::write)))
        put("rule", write(records.rule))
        put("tenders", JsonArray(records.tenders.map(::write)))
    }

    fun read(json: JsonObject): Records {
        val version = json.text("version")?.toInt()
        require(version == 1) { "These records were made by another version of the app ($version)." }
        return Records(
            company = map(json["company"]),
            papers = json.list("papers").map { paper(it.jsonObject) },
            rule = rule(json.getValue("rule").jsonObject),
            tenders = json.list("tenders").map { tender(it.jsonObject) },
        )
    }

    private fun write(paper: Paper) = buildJsonObject {
        put("kind", text(paper.kind)); put("title", text(paper.title)); put("file", text(paper.file)); put("validUntil", text(paper.validUntil))
    }

    private fun paper(o: JsonObject) = Paper(o.need("kind"), o.need("title"), o.need("file"), o.text("validUntil")?.let(LocalDate::parse))

    private fun write(rule: WatchRule) = buildJsonObject {
        put("name", text(rule.name)); put("anyOf", texts(rule.anyOf)); put("noneOf", texts(rule.noneOf)); put("places", texts(rule.places))
        put("from", text(rule.from?.toPlainString())); put("upTo", text(rule.upTo?.toPlainString())); put("minDaysLeft", JsonPrimitive(rule.minDaysLeft))
    }

    fun rule(o: JsonObject) = WatchRule(
        o.need("name"), o.texts("anyOf"), o.texts("noneOf"), o.texts("places"),
        o.text("from")?.let(::BigDecimal), o.text("upTo")?.let(::BigDecimal), o.text("minDaysLeft")?.toInt() ?: 0,
    )

    private fun write(tender: Tender) = buildJsonObject {
        val n = tender.notice
        put("title", text(n.title)); put("reference", text(n.reference)); put("issuer", text(n.issuer)); put("place", text(n.place))
        put("category", text(n.category)); put("value", text(n.value?.toPlainString())); put("closes", text(n.closes)); put("opens", text(n.opens))
        put("seenIn", text(n.seenIn)); put("hidden", JsonPrimitive(tender.hidden))
        put("changes", JsonArray(tender.changes.map { buildJsonObject { put("what", text(it.what)); put("before", text(it.before)); put("after", text(it.after)) } }))
        put("docket", tender.docket?.let(::write) ?: JsonNull)
    }

    private fun tender(o: JsonObject) = Tender(
        Opportunity(
            o.need("title"), o.text("reference"), o.text("issuer"), o.text("place"), o.text("category"), o.text("value")?.let(::BigDecimal),
            o.text("closes")?.let(LocalDateTime::parse), o.text("opens")?.let(LocalDateTime::parse), o.need("seenIn"),
        ),
        o.list("changes").map { it.jsonObject.let { c -> Change(c.need("what"), c.need("before"), c.need("after")) } },
        (o["docket"] as? JsonObject)?.let { d -> Docket(d.texts("notNeeded").toSet(), d.texts("checked").toSet(), map(d["files"]), d.texts("own")) },
        o.text("hidden") == "true",
    )

    private fun write(docket: Docket) = buildJsonObject {
        put("notNeeded", texts(docket.notNeeded)); put("checked", texts(docket.checked)); put("files", strings(docket.files)); put("own", texts(docket.own))
    }

    fun text(value: Any?): JsonElement = value?.let { JsonPrimitive(it.toString()) } ?: JsonNull
    fun texts(values: Collection<String>) = JsonArray(values.map(::JsonPrimitive))
    fun strings(values: Map<String, String>) = JsonObject(values.mapValues { JsonPrimitive(it.value) })
    private fun map(e: JsonElement?) = (e as? JsonObject).orEmpty().mapValues { it.value.jsonPrimitive.content }
}

internal fun JsonObject.text(key: String): String? = this[key]?.takeIf { it !is JsonNull }?.jsonPrimitive?.contentOrNull
internal fun JsonObject.need(key: String): String = requireNotNull(text(key)) { "$key is missing" }
internal fun JsonObject.list(key: String): List<JsonElement> = this[key]?.takeIf { it !is JsonNull }?.jsonArray.orEmpty()
internal fun JsonObject.texts(key: String): List<String> = list(key).map { it.jsonPrimitive.content }
