<!--
Nextcloud - Tasks

@author Raimund Schlüßler
@author Raghu Nayyar
@author Georg Ehrke
@author John Molakvoæ
@copyright 2018 Raimund Schlüßler <raimund.schluessler@mailbox.org>
@copyright 2018 Raghu Nayyar <beingminimal@gmail.com>
@copyright 2018 Georg Ehrke <oc.list@georgehrke.com>
@copyright 2018 John Molakvoæ <skjnldsv@protonmail.com>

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
	<NcColorPicker
		:modelValue="selectedColor"
		@update:modelValue="(color) => $emit('colorSelected', color)">
		<NcButton
			variant="tertiary"
			alignment="start"
			class="colorpicker"
			wide>
			<template #icon>
				<span class="colorpicker__preview" :style="{ 'background-color': selectedColor }" />
			</template>
			{{ t('tasks', 'Change color') }}
		</NcButton>
	</NcColorPicker>
</template>

<script>
import { translate as t } from '@nextcloud/l10n'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcColorPicker from '@nextcloud/vue/components/NcColorPicker'

export default {
	name: 'Colorpicker',
	components: {
		NcButton,
		NcColorPicker,
	},
	props: {
		selectedColor: {
			type: String,
			default: '#31CC7C',
		},
	},
	emits: ['colorSelected'],
	methods: {
		t,
	},
}
</script>

<style lang="scss" scoped>
.colorpicker__preview {
	display: block;
	width: 20px;
	height: 20px;
	border-radius: 50%;
}
</style>
