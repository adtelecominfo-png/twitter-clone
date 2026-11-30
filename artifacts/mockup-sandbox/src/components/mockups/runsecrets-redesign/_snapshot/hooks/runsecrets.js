// Visual extraction only: no Supabase data or credentials are included in the canvas.
const query = { data: [], isLoading: false, error: null, refetch: async () => {} };
const mutation = { isPending: false, error: null, mutateAsync: async () => { throw new Error("This canvas is a visual reference. Open the running app to use your account."); } };
export const isSupabaseConfigured = false;
export const useSession = () => ({user:null,profile:null,loading:false,configured:false,error:null,refresh:async()=>{},signOut:async()=>{}});
export const useAuthActions = () => ({signIn:mutation.mutateAsync,signUp:mutation.mutateAsync,resetPassword:mutation.mutateAsync,updatePassword:mutation.mutateAsync});
export const useFeed = () => query;
export const usePeople = () => query;
export const useProfile = () => ({...query,data:null});
export const usePost = () => ({...query,data:null});
export const useCommunities = () => query;
export const useNotifications = () => query;
export const useCreatePost = () => mutation;
export const usePostAction = () => mutation;
export const useFollow = () => mutation;
export const useUpdateProfile = () => mutation;
export const useReadNotifications = () => mutation;
export const useCommunityMembership = () => mutation;
