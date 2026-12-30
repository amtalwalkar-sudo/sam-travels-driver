package com.samtravels.driver
import android.content.Context
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
/** Encrypts the Worker bearer token under a non-exportable Android Keystore key. */
class BackupSessionVault(context:Context){
 private val prefs=context.getSharedPreferences("sam_backup_session",Context.MODE_PRIVATE)
 fun save(token:String){require(token.matches(Regex("[A-Za-z0-9_-]{40,100}"))){"Invalid backup session token."};val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());val packed=cipher.iv+cipher.doFinal(token.toByteArray(Charsets.UTF_8));check(prefs.edit().putString("sealed",Base64.encodeToString(packed,Base64.NO_WRAP)).commit()){"Could not persist encrypted backup session."}}
 fun read():String?{val packed=prefs.getString("sealed",null)?:return null;return try{val bytes=Base64.decode(packed,Base64.NO_WRAP);require(bytes.size>12);val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,bytes.copyOfRange(0,12)));String(cipher.doFinal(bytes.copyOfRange(12,bytes.size)),Charsets.UTF_8)}catch(_:Exception){clear();null}}
 fun clear(){prefs.edit().remove("sealed").commit()}
 private fun key():SecretKey{val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)};(store.getKey(KEY_ALIAS,null) as? SecretKey)?.let{return it};val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");generator.init(KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());return generator.generateKey()}
 companion object{private const val KEY_ALIAS="sam-travels-backup-session-v1"}
}
