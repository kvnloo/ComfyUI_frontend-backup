import { assert, describe, expect, it } from 'vitest'

import { createTestNode } from '@/lib/litegraph/src/__fixtures__/nodeHelpers'
import { LGraph } from '@/lib/litegraph/src/litegraph'
import { toNodeId } from '@comfyorg/graph-model/nodeId'
import { reportError } from '@comfyorg/telemetry/reportError'

function sourceAndTarget() {
  const graph = new LGraph()
  const source = createTestNode(graph, [], ['CLIP'], 'Source')
  const target = createTestNode(graph, ['CLIP'], [], 'Target')
  return { graph, source, target }
}

describe('LGraphNode.connect', () => {
  it('rewires to the id remembered from a link after a disconnect', () => {
    const { source, target } = sourceAndTarget()
    const original = source.connect(0, target, 0)
    assert.exists(original)
    const targetId = original.target_id
    const targetSlot = original.target_slot
    expect(typeof targetId).toBe('string')

    source.disconnectOutput(0)
    expect(target.getInputLink(0)).toBeFalsy()

    const restored = source.connect(0, targetId, targetSlot)

    expect(restored?.target_id).toBe(target.id)
    expect(target.getInputLink(0)).toBe(restored)
    expect(reportError).not.toHaveBeenCalled()
  })

  it('still accepts a numeric id', () => {
    const { source, target } = sourceAndTarget()

    const link = source.connect(0, Number(target.id), 0)

    expect(link?.target_id).toBe(target.id)
  })

  it.for([
    {
      name: 'unknown string id',
      targetId: toNodeId(999),
      reportedTargetId: '999',
      message: 'Connect: no node with id 999 in this graph'
    },
    {
      name: 'unknown numeric id',
      targetId: 999,
      reportedTargetId: '999',
      message: 'Connect: no node with id 999 in this graph'
    },
    {
      name: 'null target',
      targetId: null,
      reportedTargetId: null,
      message: 'Connect: target node is null'
    }
  ])(
    'reports and refuses $name, leaving links unchanged',
    ({ targetId, reportedTargetId, message }) => {
      const { graph, source, target } = sourceAndTarget()
      const saved = source.connect(0, target, 0)
      assert.exists(saved)

      expect(source.connect(0, targetId, 0)).toBeNull()

      expect(graph.getLink(saved.id)).toBe(saved)
      expect(target.getInputLink(0)).toBe(saved)
      expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error(message), {
        errorType: 'error_connecting_node',
        surface: 'graph',
        context: {
          graphId: graph.id,
          sourceNodeId: source.id,
          sourceNodeType: source.type,
          targetNodeId: reportedTargetId
        }
      })
    }
  )

  it('reports a detached source without serializing either node', () => {
    const { graph, source, target } = sourceAndTarget()
    graph.remove(source)

    expect(source.connect('output_0', target, 'input_0')).toBeNull()

    expect(reportError).toHaveBeenCalledExactlyOnceWith(
      new Error('Connect: source node does not belong to a graph'),
      {
        errorType: 'error_connecting_node',
        surface: 'graph',
        context: {
          sourceNodeId: source.id,
          sourceNodeType: source.type,
          requestedOutputSlot: 'output_0',
          targetNodeId: target.id,
          requestedInputSlot: 'input_0'
        }
      }
    )
    expect(target.getInputLink(0)).toBeFalsy()
  })

  it.for([
    { slot: 'missing_output', message: 'Connect: output slot name not found' },
    { slot: 1, message: 'Connect: output slot index out of range' }
  ])(
    'reports the unavailable output $slot without changing links',
    ({ slot, message }) => {
      const { graph, source, target } = sourceAndTarget()
      const saved = source.connect(0, target, 0)
      assert.exists(saved)

      expect(source.connect(slot, target, 0)).toBeNull()

      expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error(message), {
        errorType: 'error_connecting_node',
        surface: 'graph',
        context: expect.objectContaining({
          graphId: graph.id,
          sourceNodeId: source.id,
          sourceNodeType: source.type,
          requestedOutputSlot: slot,
          outputCount: 1
        })
      })
      expect(graph.getLink(saved.id)).toBe(saved)
      expect(target.getInputLink(0)).toBe(saved)
    }
  )

  it.for([
    {
      name: 'unknown name',
      slot: 'missing_input',
      redirect: undefined,
      message: 'Connect: input slot name not found'
    },
    {
      name: 'out-of-range index',
      slot: 1,
      redirect: undefined,
      message: 'Connect: input slot unavailable'
    },
    {
      name: 'redirected index',
      slot: 'input_0',
      redirect: (): number => 1,
      message: 'Connect: input slot unavailable'
    },
    {
      name: 'callback refusal',
      slot: 0,
      redirect: (): null => null,
      message: 'Connect: input slot unavailable'
    }
  ])(
    'reports an unavailable input ($name) without changing links',
    ({ slot, redirect, message }) => {
      const { graph, source, target } = sourceAndTarget()
      const saved = source.connect(0, target, 0)
      assert.exists(saved)
      target.onBeforeConnectInput = redirect

      expect(source.connect(0, target, slot)).toBeNull()

      expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error(message), {
        errorType: 'error_connecting_node',
        surface: 'graph',
        context: expect.objectContaining({
          graphId: graph.id,
          targetNodeId: target.id,
          targetNodeType: target.type,
          requestedInputSlot: slot,
          inputCount: 1
        })
      })
      expect(graph.getLink(saved.id)).toBe(saved)
      expect(target.getInputLink(0)).toBe(saved)
    }
  )
})
