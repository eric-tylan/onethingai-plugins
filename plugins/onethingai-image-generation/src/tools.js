export function getToolDefinitions(enabledModels, modelMap) {
  const tools = [];
  for (const modelId of enabledModels) {
    const adapter = modelMap.get(modelId);
    if (!adapter) continue;
    for (const [operation, label] of Object.entries(adapter.operations)) {
      tools.push({
        name: `onethingai_${modelId.replaceAll('-', '_')}_${operation}`,
        title: `${adapter.displayName}：${label}`,
        description: `${adapter.description} 操作：${label}。` + (operation === 'edit' || operation === 'compose' ? '需要提供图像输入。' : ''),
        model: modelId,
        operation,
        inputSchema: inputSchemaFor(modelId, operation),
      });
    }
  }
  return tools;
}

function inputSchemaFor(modelId, operation) {
  const properties = { prompt: { type: 'string', description: '生成或编辑指令' } };
  const required = ['prompt'];
  if (modelId === 'OIM25FE') {
    if (operation === 'edit') { properties.image = { description: '一张或多张源图像（文件或二进制输入）' }; properties.images = { type: 'array', description: '多张源图像，按顺序排列' }; }
    properties.size = { type: 'string', description: '输出尺寸' }; properties.quality = { type: 'string', description: '生成质量' };
  } else if (modelId === 'GIM3P4K') {
    if (operation === 'edit') { properties.image = { description: '一张或多张源图像' }; properties.images = { type: 'array', description: '多张源图像，按顺序排列' }; }
    if (operation === 'compose') { properties.images = { type: 'array', description: '按顺序排列的源图像' }; required.push('images'); }
    properties.size = { type: 'string' }; properties.aspect_ratio = { type: 'string' }; properties.seed = { type: 'integer' };
  } else {
    if (['references', 'layers', 'ocr'].includes(operation)) { properties.image = { description: '可公开访问的 https 图片链接或链接数组' }; required.push('image'); }
    for (const key of ['size', 'output_format', 'background', 'response_format', 'watermark']) properties[key] = { description: key };
    if (['layers', 'ocr'].includes(operation)) properties.layer_decomposition_options = { type: 'object' };
  }
  return { type: 'object', properties, required, additionalProperties: false };
}
