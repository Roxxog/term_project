<script setup lang="ts">
import { signOut } from 'firebase/auth'
import { useRoute, useRouter } from 'vue-router'
import { currentUser } from './auth'
import { auth } from './firebase'

const route = useRoute()
const router = useRouter()

async function logout() {
  await signOut(auth)
  await router.push('/login')
}
</script>

<template>
  <header v-if="currentUser">
    <span>{{ currentUser.email }}</span>
    <button v-if="route.name !== 'node-detail'" type="button" @click="logout">로그아웃</button>
  </header>

  <RouterView />
</template>
