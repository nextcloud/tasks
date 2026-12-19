<!--
Nextcloud - Tasks

This library is free software; you can redistribute it and/or
modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
License as published by the Free Software Foundation; either
version 3 of the License, or any later version.

This library is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU AFFERO GENERAL PUBLIC LICENSE for more details.

You should have received a copy of the GNU Affero General Public
License along with this library. If not, see <http://www.gnu.org/licenses/>.

-->

<template>
	<!-- Inline styles keep the toggles on one row right of the task input even
	     when the browser still serves a stale CSS chunk. -->
	<div class="subtask-visibility-toggles"
		style="display: flex; flex-wrap: nowrap; flex: 0 0 auto; align-items: center;">
		<NcButton variant="tertiary"
			class="subtask-visibility-toggle"
			data-subtask-visibility="all"
			:title="allLabel"
			:aria-label="allLabel"
			:pressed="!showAllSubtasks"
			@click="toggleShowAllSubtasks">
			<template #icon>
				<FileTree v-if="showAllSubtasks" :size="20" />
				<FileTreeOutline v-else :size="20" />
			</template>
		</NcButton>
		<NcButton variant="tertiary"
			class="subtask-visibility-toggle"
			data-subtask-visibility="completed"
			:title="completedLabel"
			:aria-label="completedLabel"
			:pressed="!showCompletedSubtasks"
			@click="toggleShowCompletedSubtasks">
			<template #icon>
				<EyeCheckOutline v-if="showCompletedSubtasks" :size="20" />
				<EyeOffOutline v-else :size="20" />
			</template>
		</NcButton>
	</div>
</template>

<script>
import { translate as t } from '@nextcloud/l10n'
import NcButton from '@nextcloud/vue/components/NcButton'

import EyeCheckOutline from 'vue-material-design-icons/EyeCheckOutline.vue'
import EyeOffOutline from 'vue-material-design-icons/EyeOffOutline.vue'
import FileTree from 'vue-material-design-icons/FileTree.vue'
import FileTreeOutline from 'vue-material-design-icons/FileTreeOutline.vue'

import { mapGetters, mapMutations } from 'vuex'

export default {
	name: 'SubtaskVisibilityToggles',
	components: {
		NcButton,
		EyeCheckOutline,
		EyeOffOutline,
		FileTree,
		FileTreeOutline,
	},
	computed: {
		...mapGetters({
			showCompletedSubtasks: 'showCompletedSubtasks',
			showAllSubtasks: 'showAllSubtasks',
		}),

		completedLabel() {
			return this.showCompletedSubtasks
				? t('tasks', 'Hide closed subtasks')
				: t('tasks', 'Show closed subtasks')
		},

		allLabel() {
			return this.showAllSubtasks
				? t('tasks', 'Hide subtasks')
				: t('tasks', 'Show subtasks')
		},
	},
	methods: {
		...mapMutations([
			'toggleShowCompletedSubtasks',
			'toggleShowAllSubtasks',
		]),
	},
}
</script>

<style lang="scss" scoped>
.subtask-visibility-toggles {
	display: flex;
	flex-wrap: nowrap;
	flex: 0 0 auto;
	align-items: center;
}
</style>
