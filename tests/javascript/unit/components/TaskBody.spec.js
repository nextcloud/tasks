import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import Star from 'vue-material-design-icons/Star.vue'
import StarOutline from 'vue-material-design-icons/StarOutline.vue'
import TaskBody from '../../../../src/components/TaskBody.vue'
import router from '../../../../src/router.js'
import { store } from '../setupStore.js'

/**
 * Mounts the task body for a task of the test calendar
 *
 * @param {string} taskUri The uri of the task
 * @return {object} The wrapper
 */
function mountTask(taskUri) {
	return mount(TaskBody, {
		props: { task: store.getters.getTaskByUri(taskUri) },
		global: {
			plugins: [store, router],
			stubs: { TaskDragContainer: true },
		},
	})
}

describe('TaskBody.vue', () => {
	'use strict'

	it('shows a filled star if the task has a priority', () => {
		const wrapper = mountTask('pwen4kz19g.ics')

		expect(wrapper.findComponent(Star).exists()).toBe(true)
		expect(wrapper.findComponent(StarOutline).exists()).toBe(false)
	})

	it('shows an outlined star if the task has no priority', () => {
		const wrapper = mountTask('pwen4kz20g.ics')

		expect(wrapper.findComponent(Star).exists()).toBe(false)
		expect(wrapper.findComponent(StarOutline).exists()).toBe(true)
	})
})
