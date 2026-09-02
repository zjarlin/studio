package site.addzero.biz.system.user

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class UserProfileAvatarValidationTest {
    @Test
    fun `accepts absolute HTTP URLs and root relative paths`() {
        assertTrue("https://files.example/avatar.png".isValidAvatarUrlReference())
        assertTrue("/infra/file/content/42".isValidAvatarUrlReference())
    }

    @Test
    fun `rejects unsafe or ambiguous URL references`() {
        assertFalse("infra/file/content/42".isValidAvatarUrlReference())
        assertFalse("//files.example/avatar.png".isValidAvatarUrlReference())
        assertFalse("javascript:alert(1)".isValidAvatarUrlReference())
        assertFalse("not a uri".isValidAvatarUrlReference())
    }
}
