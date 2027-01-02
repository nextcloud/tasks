import { shallowMount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import HeaderBar from '../../../../src/components/HeaderBar.vue'
import { store } from '../setupStore.js'

describe('HeaderBar.vue', () => {
	'use strict'

	it('places the subtask visibility toggles left of the filter button', () => {
		const wrapper = shallowMount(HeaderBar, {
			global: {
				plugins: [store],
				mocks: {
					$route: { params: { collectionId: 'all' } },
				},
				stubs: {
					NcTextField: true,
					CreateMultipleTasksDialog: true,
				},
			},
		})
		const children = Array.from(wrapper.element.children).map((element) => element.tagName.toLowerCase())
		const togglesIndex = children.indexOf('subtask-visibility-toggles-stub')
		const filterIndex = children.indexOf('filter-dropdown-stub')

		expect(togglesIndex).toBeGreaterThan(-1)
		expect(filterIndex).toBe(togglesIndex + 1)
	})
})
