package com.samtravels.driver

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverArchitectureBoundaryTest {
    private val sourceRoot = File("src/main/java/com/samtravels/driver")

    private fun source(name: String): String =
        File(sourceRoot, name).readText()

    @Test
    fun `write responsibilities stay separated behind one database facade`() {
        val facade = source("DriverStateWriteOperations.kt")
        val database = source("DriverStateDatabase.kt")
        val operationFiles = listOf(
            "DriverCorrectionWriteOperation.kt",
            "DriverFuelWriteOperation.kt",
            "DriverCancellationWriteOperation.kt",
            "DriverShiftWriteOperation.kt",
            "DriverTripWriteOperation.kt",
        )

        operationFiles.forEach { name ->
            val operation = source(name)
            assertTrue("$name must use the shared database", operation.contains("DriverStateDatabase"))
            assertTrue("$name must begin one transaction", operation.windowed("beginTransaction()".length).count { it == "beginTransaction()" } == 1)
            assertTrue("$name must close its transaction", operation.windowed("endTransaction()".length).count { it == "endTransaction()" } == 1)
            assertTrue("$name must persist its operation receipt atomically", operation.contains("DriverOperationReceipts.insert(db, operationId, digest, committedAt)"))
            assertFalse("$name must not create another database", operation.contains("SQLiteOpenHelper("))
        }

        listOf("saveCorrection", "saveFuelEntry", "saveCancellationTransition", "saveShift", "saveTripTransition").forEach { method ->
            assertTrue("Database facade must synchronize $method", database.contains("@Synchronized fun $method"))
            assertTrue("Write facade must delegate $method", facade.contains("$method("))
        }
        assertFalse("Write facade must not own SQL transactions", facade.contains("beginTransaction()"))
        assertFalse("Write facade must not issue SQL queries", facade.contains("rawQuery("))
        assertFalse("Write facade must not construct database values", facade.contains("ContentValues"))
    }

    @Test
    fun `overlay presentation cannot reach write internals or raw SQLite`() {
        val presentationFiles = listOf(
            "DriverOverlayWindowPresenter.kt",
            "DriverOverlayStatePresenter.kt",
            "DriverOverlayFormHost.kt",
        )
        val forbidden = listOf(
            "DriverStateWriteOperations",
            "DriverCorrectionWriteOperation",
            "DriverFuelWriteOperation",
            "DriverCancellationWriteOperation",
            "DriverShiftWriteOperation",
            "DriverTripWriteOperation",
            "DriverOperationReceipts",
            "SQLiteDatabase",
            "SQLiteOpenHelper",
        )

        presentationFiles.forEach { name ->
            val text = source(name)
            forbidden.forEach { dependency ->
                assertFalse("$name must not depend on $dependency", text.contains(dependency))
            }
        }
    }

    @Test
    fun `domain policies remain independent of Android and persistence layers`() {
        val policyFiles = listOf(
            "BusinessTime.kt",
            "ClockDriftDetector.kt",
            "DriverLifecycleRecoveryPolicy.kt",
            "DriverLifecycleRecoveryProjection.kt",
            "DriverOverlayWindowPolicy.kt",
            "OverlayGesturePolicy.kt",
            "OverlayTimerPolicy.kt",
        )
        val forbidden = listOf(
            "import android.",
            "DriverStateDatabase",
            "DriverStateWriteOperations",
            "DriverOperationReceipts",
            "SQLiteDatabase",
            "SQLiteOpenHelper",
            "DriverOverlayService",
        )

        policyFiles.forEach { name ->
            val text = source(name)
            forbidden.forEach { dependency ->
                assertFalse("$name must not depend on $dependency", text.contains(dependency))
            }
        }
    }

    @Test
    fun `SQLite database lifecycle has one owner`() {
        val kotlinFiles = sourceRoot.listFiles()
            ?.filter { it.isFile && it.extension == "kt" }
            ?: error("Android Kotlin source directory is missing")
        val owners = kotlinFiles.filter { file ->
            file.readText().contains("SQLiteOpenHelper(")
        }.map { it.name }

        assertTrue("DriverStateDatabase must own SQLiteOpenHelper: $owners", owners == listOf("DriverStateDatabase.kt"))
    }
}
