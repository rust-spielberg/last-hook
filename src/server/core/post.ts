import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'Last Hook — Today’s Joinery Puzzle',
    entry: 'default',
  });
};
