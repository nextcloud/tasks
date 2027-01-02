import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import NcColorPicker from '@nextcloud/vue/components/NcColorPicker'
import Colorpicker from '../../../../src/components/AppNavigation/Colorpicker.vue'

describe('Colorpicker.vue', () => {
	'use strict'

	it('passes the selected color to the color picker', () => {
		const wrapper = mount(Colorpicker, { props: { selectedColor: '#317CCC' } })

		expect(wrapper.findComponent(NcColorPicker).props('modelValue')).toBe('#317CCC')
	})

	it('emits the newly picked color', async () => {
		const wrapper = mount(Colorpicker, { props: { selectedColor: '#317CCC' } })

		await wrapper.findComponent(NcColorPicker).vm.$emit('update:modelValue', '#FF7A66')

		expect(wrapper.emitted('colorSelected')).toEqual([['#FF7A66']])
	})
})
