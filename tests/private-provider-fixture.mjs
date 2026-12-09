// Loaded only by the private HTTP test. All unexpected destinations fail.
globalThis.fetch = async (url, init) => {
  if (url === 'https://api.tavily.com/usage') return Response.json({
    account: {
      current_plan: 'Researcher',
      plan_usage: 0,
      plan_limit: 1000,
      paygo_limit: null,
      paygo_usage: 0
    }
  });
  if (url === 'https://api.tavily.com/search') {
    const {
      query
    } = JSON.parse(init.body);
    const older = query.includes('iPhone 15');
    return Response.json({
      results: [{
        title: (older ? 'iPhone 15' : 'iPhone 16') + ' - Tech Specs',
        url: 'https://support.apple.com/en-us/' + (older ? '111831' : '121029'),
        content: 'Video playback: Up to ' + (older ? 20 : 22) + ' hours; Video playback (streamed): Up to ' + (older ? 16 : 18) + ' hours.'
      }]
    });
  }
  if (url.startsWith('https://api.cloudflare.com/client/v4/accounts/' + '1'.repeat(32) + '/ai/run/@cf/'))
    return Response.json({
      success: true,
      result: {
        response: '{"facts":[],"findings":[],"highlights":["s1","s2"]}'
      }
    });
  throw Error('Unexpected test request');
};
