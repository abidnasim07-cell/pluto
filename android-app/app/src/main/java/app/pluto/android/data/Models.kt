package app.pluto.android.data

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.jsonPrimitive
import java.math.BigDecimal
import java.math.RoundingMode

/** Money is held in paise (whole numbers), so sums are always exact. The server speaks rupees. */
typealias Paise = Long

object PaiseSerializer : KSerializer<Long> {
    override val descriptor = PrimitiveSerialDescriptor("Paise", PrimitiveKind.STRING)
    override fun serialize(encoder: Encoder, value: Long) = encoder.encodeString(rupees(value))
    override fun deserialize(decoder: Decoder): Long {
        val raw = if (decoder is JsonDecoder) decoder.decodeJsonElement().jsonPrimitive.content else decoder.decodeString()
        return BigDecimal(raw).movePointRight(2).setScale(0, RoundingMode.HALF_UP).toLong()
    }
}

/** 125050 -> "1250.50", the form Postgres accepts for a numeric column. */
fun rupees(paise: Paise): String = BigDecimal.valueOf(paise, 2).toPlainString()

val AppJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = true
}

@Serializable
enum class ClaimStatus {
    @SerialName("draft") Draft,
    @SerialName("submitted") Submitted,
    @SerialName("approved") Approved,
    @SerialName("rejected") Rejected,
    @SerialName("paid") Paid,
}

@Serializable
data class Person(@SerialName("full_name") val fullName: String? = null, val email: String? = null) {
    val display: String get() = fullName?.ifBlank { null } ?: email?.ifBlank { null } ?: "Unknown"
}

@Serializable
data class Claim(
    val id: String,
    @SerialName("claim_number") val claimNumber: Long? = null,
    @SerialName("posted_number") val postedNumber: Long? = null,
    @SerialName("user_id") val userId: String,
    val title: String,
    val status: ClaimStatus = ClaimStatus.Draft,
    @SerialName("total_amount") @Serializable(PaiseSerializer::class) val total: Paise = 0,
    @SerialName("approved_amount") @Serializable(PaiseSerializer::class) val approved: Paise? = null,
    @SerialName("revised_at") val revisedAt: String? = null,
    @SerialName("approval_reversed_at") val approvalReversedAt: String? = null,
    @SerialName("submitted_at") val submittedAt: String? = null,
    @SerialName("reviewed_at") val reviewedAt: String? = null,
    @SerialName("review_comment") val reviewComment: String? = null,
    @SerialName("auto_approved") val autoApproved: Boolean = false,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class CategoryName(val name: String)

@Serializable
data class ClaimItem(
    val id: String,
    @SerialName("claim_id") val claimId: String,
    @SerialName("expense_date") val date: String,
    @SerialName("category_id") val categoryId: String? = null,
    val description: String,
    val source: String? = null,
    @Serializable(PaiseSerializer::class) val amount: Paise,
    @SerialName("approved_amount") @Serializable(PaiseSerializer::class) val approved: Paise? = null,
    @SerialName("cut_reason") val cutReason: String? = null,
    @SerialName("receipt_path") val receiptPath: String? = null,
    @SerialName("expense_categories") val category: CategoryName? = null,
)

@Serializable
data class Category(
    val id: String,
    val name: String,
    @SerialName("receipt_threshold") @Serializable(PaiseSerializer::class) val receiptThreshold: Paise? = null,
    @SerialName("max_amount") @Serializable(PaiseSerializer::class) val maxAmount: Paise? = null,
)

@Serializable
data class ClaimEvent(
    val id: String,
    @SerialName("to_status") val toStatus: ClaimStatus = ClaimStatus.Draft,
    val comment: String? = null,
    @SerialName("created_at") val createdAt: String,
    @SerialName("profiles") val actor: Person? = null,
)

@Serializable
data class RevisionLine(
    @SerialName("item_id") val itemId: String,
    val description: String = "",
    @Serializable(PaiseSerializer::class) val old: Paise = 0,
    @Serializable(PaiseSerializer::class) val new: Paise = 0,
    val reason: String = "",
)

@Serializable
data class ClaimRevision(
    val id: String,
    @SerialName("old_total") @Serializable(PaiseSerializer::class) val oldTotal: Paise,
    @SerialName("new_total") @Serializable(PaiseSerializer::class) val newTotal: Paise,
    val lines: List<RevisionLine> = emptyList(),
    val comment: String? = null,
    @SerialName("created_at") val createdAt: String,
    @SerialName("reversed_at") val reversedAt: String? = null,
)

@Serializable
data class Payment(
    val id: String,
    @SerialName("payment_number") val number: Long,
    @SerialName("employee_id") val employeeId: String,
    @Serializable(PaiseSerializer::class) val amount: Paise,
    @SerialName("paid_on") val paidOn: String,
    val reference: String? = null,
    val note: String? = null,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class Adjustment(
    val id: String,
    @SerialName("adjustment_number") val number: Long,
    @SerialName("from_user") val fromUser: String,
    @SerialName("to_user") val toUser: String,
    @Serializable(PaiseSerializer::class) val amount: Paise,
    @SerialName("adjusted_on") val adjustedOn: String,
    val note: String? = null,
    @SerialName("created_at") val createdAt: String,
    @SerialName("from_p") val from: Person? = null,
    @SerialName("to_p") val to: Person? = null,
)

@Serializable
data class Organization(
    val name: String,
    @SerialName("org_code") val code: String,
    @SerialName("receipt_threshold") @Serializable(PaiseSerializer::class) val receiptThreshold: Paise = 50_000,
    @SerialName("auto_approve_limit") @Serializable(PaiseSerializer::class) val autoApproveLimit: Paise = 0,
    @SerialName("allow_future_dates") val allowFutureDates: Boolean = false,
    /** Any of "category", "description" and "source": what a claim can't be sent without. */
    @SerialName("required_fields") val requiredFields: List<String> = emptyList(),
)

@Serializable
data class Profile(
    @SerialName("org_id") val orgId: String? = null,
    @SerialName("full_name") val fullName: String? = null,
    @SerialName("organizations") val org: Organization? = null,
)

@Serializable
data class RoleRow(val role: String)

/** Something good (or not) that happened to the person's claims since they last looked. */
@Serializable
data class News(
    val kind: Kind,
    val id: String,
    val title: String,
    @Serializable(PaiseSerializer::class) val amount: Paise,
) {
    @Serializable
    enum class Kind { Approved, SentBack, PaidOut }
}

/** Everything the app shows, kept on the phone so it opens instantly and works offline. */
@Serializable
data class Snapshot(
    val userId: String,
    val profile: Profile,
    val claims: List<Claim> = emptyList(),
    val items: List<ClaimItem> = emptyList(),
    val payments: List<Payment> = emptyList(),
    val adjustments: List<Adjustment> = emptyList(),
    val categories: List<Category> = emptyList(),
    val news: List<News> = emptyList(),
    val syncedAt: Long = 0,
)
