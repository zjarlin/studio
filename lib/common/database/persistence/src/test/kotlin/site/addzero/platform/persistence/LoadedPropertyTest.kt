package site.addzero.platform.persistence

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

class LoadedPropertyTest {
    @Test
    fun skipsGetterWhenPropertyIsUnloaded() {
        val source = LoadedPropertyExample {}
        var getterCalled = false

        val value = source.loaded("value") {
            getterCalled = true
            this.value
        }

        assertNull(value)
        assertFalse(getterCalled)
    }

    @Test
    fun readsLoadedProperty() {
        val source = LoadedPropertyExample {
            value = "loaded"
        }

        assertEquals("loaded", source.loaded("value") { value })
        assertEquals("loaded", source.loaded("value", LoadedPropertyExample::value))
    }
}
