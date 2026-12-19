import SubtaskVisibilityToggles from '../../../../src/components/SubtaskVisibilityToggles.vue'
import tasks from '../../../../src/store/tasks.js'

import { mount } from '@vue/test-utils'
import { createStore } from 'vuex'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

describe('SubtaskVisibilityToggles.vue', () => {
	'use strict'

	let store

	const resetState = () => {
		if (!store.state.tasks.showCompletedSubtasks) {
			store.commit('toggleShowCompletedSubtasks')
		}
		if (!store.state.tasks.showAllSubtasks) {
			store.commit('toggleShowAllSubtasks')
		}
	}

	beforeEach(() => {
		store = createStore({
			modules: { tasks },
		})
		resetState()
	})

	afterEach(() => {
		resetState()
	})

	const mountToggles = () => mount(SubtaskVisibilityToggles, {
		global: {
			plugins: [store],
		},
	})

	it('places the subtasks toggle left of the completed toggle', () => {
		const wrapper = mountToggles()
		const buttons = wrapper.findAll('[data-subtask-visibility]')

		expect(buttons).toHaveLength(2)
		expect(buttons[0].attributes('data-subtask-visibility')).toBe('all')
		expect(buttons[1].attributes('data-subtask-visibility')).toBe('completed')
		expect(buttons[0].attributes('aria-pressed')).toBe('false')
		expect(buttons[1].attributes('aria-pressed')).toBe('false')
		expect(buttons[0].find('.file-tree-icon').exists()).toBe(true)
		expect(buttons[1].find('.eye-check-outline-icon').exists()).toBe(true)
	})

	it('toggles all subtasks and updates the icon and label', async () => {
		const wrapper = mountToggles()
		const button = wrapper.find('[data-subtask-visibility="all"]')

		await button.trigger('click')

		expect(store.state.tasks.showAllSubtasks).toBe(false)
		expect(button.attributes('aria-pressed')).toBe('true')
		expect(button.attributes('title')).toBe('Show subtasks')
		expect(button.find('.file-tree-outline-icon').exists()).toBe(true)
		expect(button.find('.file-tree-icon').exists()).toBe(false)

		await button.trigger('click')

		expect(store.state.tasks.showAllSubtasks).toBe(true)
		expect(button.attributes('title')).toBe('Hide subtasks')
		expect(button.find('.file-tree-icon').exists()).toBe(true)
	})

	it('toggles completed subtasks and updates the icon and label', async () => {
		const wrapper = mountToggles()
		const button = wrapper.find('[data-subtask-visibility="completed"]')

		await button.trigger('click')

		expect(store.state.tasks.showCompletedSubtasks).toBe(false)
		expect(button.attributes('aria-pressed')).toBe('true')
		expect(button.attributes('title')).toBe('Show closed subtasks')
		expect(button.find('.eye-off-outline-icon').exists()).toBe(true)
		expect(button.find('.eye-check-outline-icon').exists()).toBe(false)

		await button.trigger('click')

		expect(store.state.tasks.showCompletedSubtasks).toBe(true)
		expect(button.attributes('title')).toBe('Hide closed subtasks')
		expect(button.find('.eye-check-outline-icon').exists()).toBe(true)
	})
})
