// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.30;

interface SettlementToken {
    function decimals() external view returns (uint8);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address,address) external view returns(uint256);
    function transfer(address to,uint256 value) external returns (bool);
    function transferFrom(address from,address to,uint256 value) external returns (bool);
}
interface ContractWallet {
    function isValidSignature(bytes32 digest,bytes calldata signature) external view returns(bytes4);
}

/// Test deployments only. A receipt never counts as a vote.
/// Separate entitlements ensure that a blocked transfer cannot redirect any other claim.
contract DueByteEscrowV4 {
    SettlementToken public immutable token;
    uint256 private immutable network;
    bytes32 public immutable DOMAIN_SEPARATOR;
    bytes32 constant PROOF=keccak256("Appointment(bytes32 agreement,uint32 round,address account,uint8 role,bytes32 mandate,uint64 expires)");
    enum Phase { Empty, Held, Reported, Challenged, Allocated, Complete }
    struct Terms {
        bytes32 commitment;
        address payer;
        address recipient;
        address reviewer;
        address appeal;
        address substitute;
        uint128 principal;
        uint128 fee;
        uint64 fundBy;
        uint64 reviewBy;
        uint32 window;
    }
    struct Deal {
        Terms terms;
        Phase phase;
        uint32 round;
        uint64 receiptBy;
        uint64 objectBy;
        uint64 appealBy;
        bytes32 report;
        uint128 award;
        uint8 seen;
        uint8 votes;
        uint8 outstanding;
        bool missed;
    }
    mapping(bytes32=>Deal) private deals;
    mapping(bytes32=>mapping(address=>bool)) public retired;
    mapping(bytes32=>mapping(address=>uint256)) public owed;
    uint256 public reserved;
    bool private busy;
    event Recorded(bytes32 indexed id,uint32 round,Phase phase,bytes32 report,uint128 award);
    event Appointed(bytes32 indexed id,uint32 round,address reviewer,bytes32 mandate,uint256 bond,uint256 advance);
    event Response(bytes32 indexed id,uint32 round,address actor,uint8 action);
    event Ruling(bytes32 indexed id,uint32 round,address authority,bytes32 report);
    event Paid(bytes32 indexed id,uint32 round,address beneficiary,uint256 amount);

    constructor(SettlementToken asset) {
        require(block.chainid>=31338 && block.chainid<=31344);
        require(asset.decimals()==(block.chainid==31340 ? 18 : 6));
        network=block.chainid;
        token=asset;
        DOMAIN_SEPARATOR=keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("DueByte Escrow"),keccak256("4"),block.chainid,address(this)));
    }
    modifier guard() {
        require(!busy && block.chainid==network);
        busy=true;
        _;
        require(token.balanceOf(address(this))>=reserved);
        busy=false;
    }
    function read(bytes32 id) external view returns(Deal memory) {return deals[id];}
    function valid(address who) private view returns(bool) {
        return who!=address(0) && who!=address(this) && who!=address(token);
    }
    function proof(bytes32 id,uint32 round,address who,uint8 role,bytes32 mandate,uint64 until,bytes calldata sig) private view {
        bytes32 digest=keccak256(abi.encodePacked(hex"1901",DOMAIN_SEPARATOR,
            keccak256(abi.encode(PROOF,id,round,who,role,mandate,until))));
        if(who.code.length!=0) {
            require(ContractWallet(who).isValidSignature(digest,sig)==0x1626ba7e);
        } else {
            require(sig.length==65);
            bytes32 r=bytes32(sig[:32]);
            bytes32 s=bytes32(sig[32:64]);
            require(uint256(s)<=0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0);
            require(ecrecover(digest,uint8(sig[64]),r,s)==who);
        }
    }
    function move(address from,address to,uint256 value) private {
        if(from!=address(this))require(token.allowance(from,address(this))==value);
        uint256 a=token.balanceOf(from);
        uint256 b=token.balanceOf(to);
        bytes memory payload=from==address(this)
            ? abi.encodeCall(SettlementToken.transfer,(to,value))
            : abi.encodeCall(SettlementToken.transferFrom,(from,to,value));
        (bool ok,bytes memory data)=address(token).call(payload);
        require(ok && (data.length==0 || (data.length==32 && abi.decode(data,(bool)))));
        require(token.balanceOf(from)==a-value && token.balanceOf(to)==b+value);
    }
    function record(bytes32 id,Deal storage d,Phase phase) private {
        d.phase=phase;
        emit Recorded(id,d.round,phase,d.report,d.award);
    }
    // Optional pre-agreed, deal-specific fallback. Never appoint after funding.
    struct Panel { address[3] members; bytes32 policy; }
    mapping(bytes32=>Panel) private panels;
    event PanelBound(bytes32 indexed id,bytes32 policy,address[3] members);
    function panel(bytes32 id) external view returns(Panel memory){return panels[id];}
struct Limit {address account; uint128 amount;}
    struct Stage {bytes32 condition; uint64 due; uint128 exitAward; Limit[] priority;}
    struct Schedule {Terms terms; Panel group; address lastResort; Stage[] stages; address[] payees;}
    mapping(bytes32=>bool) public funded;
    mapping(bytes32=>bytes32) public parent;
    mapping(bytes32=>mapping(address=>bool)) private restricted;
    mapping(bytes32=>Limit[]) private priorities;
    mapping(bytes32=>address) public finalAuthority;
    mapping(bytes32=>uint128) public exitAward;
    event StageFunded(bytes32 indexed schedule,bytes32 indexed id,uint8 index,bytes32 condition,uint64 due);
    function scheduleId(Schedule calldata s) public view returns(bytes32){
        return keccak256(abi.encode(network,address(this),address(token),s));
    }
    function fundSchedule(Schedule calldata s,bytes[] calldata approvals) external guard {
        Terms memory t=s.terms;
        require(msg.sender==t.payer && t.commitment!=0 && s.group.policy!=0);
        require(block.timestamp<t.fundBy && t.reviewBy>t.fundBy && t.window>=1 days && t.window<=30 days);
        require(t.fee>=2 && t.fee<=t.principal && s.stages.length>0 && s.stages.length<=32);
        require(s.payees.length>0 && s.payees.length<=10 && s.payees[0]==t.recipient);
        bytes32 root=scheduleId(s);
        require(!funded[root] && approvals.length==8+s.payees.length);
        funded[root]=true;
        address[8] memory roles=[t.payer,t.reviewer,t.appeal,t.substitute,s.group.members[0],s.group.members[1],s.group.members[2],s.lastResort];
        for(uint8 i=0;i<approvals.length;i++){
            address a=i<8?roles[i]:s.payees[i-8];
            require(valid(a)&&!restricted[root][a]);
            restricted[root][a]=true;
            proof(root,1,a,40+i,t.commitment,t.fundBy,approvals[i]);
        }
        uint256 total;
        uint256 fees;
        uint256 bond;
        uint256 used;
        for(uint8 i=0;i<s.stages.length;i++){
            Stage calldata st=s.stages[i];
            require(st.condition!=0 && st.due>t.fundBy && st.due<=t.reviewBy);
            for(uint8 j=0;j<i;j++)require(st.condition!=s.stages[j].condition);
            bytes32 id=keccak256(abi.encode(root,i));
            require(st.priority.length>0 && st.priority.length<=s.payees.length);
            uint256 cap;
            uint256 included;
            for(uint256 j=0;j<st.priority.length;j++){
                Limit calldata row=st.priority[j];
                uint256 bit;
                for(uint256 k=0;k<s.payees.length;k++)if(s.payees[k]==row.account)bit=1<<k;
                require(row.amount>0 && bit!=0 && (included&bit)==0);
                included|=bit;
                priorities[id].push(row);
                cap+=row.amount;
            }
            require((included&1)!=0 && st.exitAward<=cap);
            exitAward[id]=st.exitAward;
            used|=included;
            total+=cap;
            require(total<=t.principal);
            uint256 fee=total*t.fee/t.principal-fees;
            require(fee>=2 && fee<=cap);
            fees+=fee;
            bond+=fee/2;
            Deal storage d=deals[id];
            require(d.phase==Phase.Empty);
            d.terms=t;
            d.terms.principal=uint128(cap);
            d.terms.fee=uint128(fee);
            d.round=1;
            panels[id]=s.group;
            finalAuthority[id]=s.lastResort;
            parent[id]=root;
            emit StageFunded(root,id,i,st.condition,st.due);
            emit PanelBound(id,s.group.policy,s.group.members);
            emit Appointed(id,1,t.reviewer,t.commitment,fee/2,fee/2);
            record(id,d,Phase.Held);
        }
        require(total==t.principal && fees==t.fee && used==(1<<s.payees.length)-1);
        move(t.reviewer,address(this),bond);
        move(t.payer,address(this),total+fees);
        move(address(this),t.reviewer,bond);
        reserved+=total+fees;
    }
    // Mutual settlement is possible during the dispute, including after a
    // failed quorum. A separately appointed last reviewer has a bounded term.
    function jointRule(bytes32 id,uint32 round,bytes32 report,uint128 award,uint64 until,bytes[2] calldata signatures) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Challenged && round==d.round && report!=0 && award<=d.terms.principal);
        require(block.timestamp<until && until<=block.timestamp+7 days);
        bytes32 permission=keccak256(abi.encode("DueByte joint v4",report,award,d.appealBy));
        proof(id,round,d.terms.payer,70,permission,until,signatures[0]);
        proof(id,round,d.terms.recipient,71,permission,until,signatures[1]);
        d.report=report;
        d.award=award;
        emit Ruling(id,round,address(0),report);
        allocate(id,d);
    }
    function finalRule(bytes32 id,uint32 round,bytes32 report,uint128 award,uint64 until,bytes calldata sig) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Challenged && round==d.round && report!=0 && award<=d.terms.principal);
        require(block.timestamp>=d.appealBy+14 days && block.timestamp<d.appealBy+21 days);
        require(msg.sender==finalAuthority[id] && until>block.timestamp && until<=block.timestamp+7 days);
        proof(id,round,msg.sender,82,keccak256(abi.encode("DueByte appeal v4",report,award,d.appealBy)),until,sig);
        d.report=report;
        d.award=award;
        emit Ruling(id,round,msg.sender,report);
        allocate(id,d);
    }
    // Only the split explicitly included in everyone's schedule can be requested.
    function agreedExit(bytes32 id,uint32 round) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Challenged && d.round==round);
        require(block.timestamp>=d.appealBy+21 days);
        party(d);
        d.award=exitAward[id];
        d.report=keccak256(abi.encode("DueByte agreed exit v4",parent[id],id,round,d.award,d.appealBy));
        emit Ruling(id,round,address(this),d.report);
        allocate(id,d);
    }

    // Two independent signatures on one report and split. No discretionary receiver.
    function panelRule(bytes32 id,uint32 round,bytes32 reason,uint128 award,uint64 until,uint8[2] calldata seats,bytes[2] calldata sig) external guard {
        Deal storage d=deals[id];
        Panel storage group=panels[id];
        require(d.phase==Phase.Challenged && d.round==round && group.policy!=0);
        require(block.timestamp>=d.appealBy+7 days && block.timestamp<d.appealBy+14 days && block.timestamp<until && until<=block.timestamp+7 days);
        require(reason!=0 && award<=d.terms.principal && seats[0]<seats[1] && seats[1]<3);
        bytes32 binding=keccak256(abi.encode("DueByte ruling v1",group.policy,reason,award,d.appealBy));
        for(uint8 i=0;i<2;i++)proof(id,round,group.members[seats[i]],20+seats[i],binding,until,sig[i]);
        d.report=reason;
        d.award=award;
        emit Ruling(id,round,address(this),reason);
        allocate(id,d);
    }
    function decide(bytes32 id,uint32 round,bytes32 report,uint128 award) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Held && d.round==round && report!=0 && award<=d.terms.principal);
        require(msg.sender==d.terms.reviewer && block.timestamp<d.terms.reviewBy);
        d.report=report;
        d.award=award;
        d.receiptBy=uint64(block.timestamp+7 days);
        record(id,d,Phase.Reported);
    }
    function party(Deal storage d) private view returns(uint8) {
        if(msg.sender==d.terms.payer)return 1;
        require(msg.sender==d.terms.recipient);
        return 2;
    }
    // 0 = received, 1 = explicit approval, 2 = objection.
    function respond(bytes32 id,uint32 round,bytes32 report,uint128 award,uint8 action) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Reported && d.round==round && d.report==report && d.award==award);
        uint8 bit=party(d);
        require(block.timestamp<(d.seen==3?d.objectBy:d.receiptBy));
        emit Response(id,round,msg.sender,action);
        if(action==0){
            require(d.seen & bit==0);
            d.seen|=bit;
            if(d.seen==3)d.objectBy=uint64(block.timestamp)+d.terms.window;
        }else if(action==1){
            require(d.seen==3 && d.votes & bit==0);
            d.votes|=bit;
            if(d.votes==3)allocate(id,d);
        }else{
            require(action==2);
            challenge(id,d,uint64(block.timestamp));
        }
    }
    function challenge(bytes32 id,Deal storage d,uint64 start) private {
        d.missed=d.phase==Phase.Held;
        d.appealBy=start+7 days;
        record(id,d,Phase.Challenged);
    }
    function escalate(bytes32 id,uint32 round) external guard {
        Deal storage d=deals[id];
        require(d.round==round && (d.phase==Phase.Held || d.phase==Phase.Reported));
        uint64 deadline=d.phase==Phase.Held?d.terms.reviewBy:(d.seen==3?d.objectBy:d.receiptBy);
        require(block.timestamp>=deadline || (msg.sender==d.terms.reviewer && d.phase==Phase.Held));
        challenge(id,d,uint64(block.timestamp));
    }
    function rule(bytes32 id,uint32 round,bytes32 reason,uint128 award,uint64 until,bytes calldata sig) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Challenged && d.round==round && reason!=0 && award<=d.terms.principal);
        require(msg.sender==(block.timestamp<d.appealBy?d.terms.appeal:d.terms.substitute));
        require(block.timestamp<d.appealBy+7 days);
        require(until>block.timestamp && until<=block.timestamp+7 days);
        proof(id,round,msg.sender,msg.sender==d.terms.appeal?80:81,keccak256(abi.encode("DueByte appeal v4",reason,award,d.appealBy)),until,sig);
        d.report=reason;
        d.award=award;
        emit Ruling(id,round,msg.sender,reason);
        allocate(id,d);
    }
    // During a challenge the parties can jointly appoint a new reviewer.
    // No one can take the balance because a deadline expired.
    function replace(bytes32 id,uint32 round,address next,bytes32 mandate,uint64 until,bytes[3] calldata sig) external guard {
        Deal storage d=deals[id];
        Terms storage t=d.terms;
        require(d.phase==Phase.Challenged && d.round==round && round<81 && block.timestamp<until && until<=block.timestamp+400 days);
        require(!restricted[parent[id]][next]);
        require(valid(next) && next!=t.reviewer && !retired[id][next] && next!=t.payer &&
            next!=t.recipient && next!=t.appeal && next!=t.substitute && mandate!=0);
        require(msg.sender==next);
        for(uint8 i=0;i<3;i++)require(next!=panels[id].members[i]);
        bytes32 change=keccak256(abi.encode(next,mandate));
        proof(id,round+1,t.payer,0,change,until,sig[0]);
        proof(id,round+1,t.recipient,1,change,until,sig[1]);
        proof(id,round+1,next,2,change,until,sig[2]);
        uint256 half=t.fee/2;
        move(next,address(this),half);
        move(address(this),next,half);
        retired[id][t.reviewer]=true;
        t.reviewer=next;
        t.reviewBy=until;
        d.round++;
        d.report=0;
        d.award=0;
        d.votes=0;
        d.seen=0;
        d.missed=false;
        d.receiptBy=0;
        d.objectBy=0;
        d.appealBy=0;
        emit Appointed(id,d.round,next,mandate,half,half);
        record(id,d,Phase.Held);
    }
    function allocate(bytes32 id,Deal storage d) private {
        Terms storage t=d.terms;
        uint256 remaining=d.award;
        Limit[] storage caps=priorities[id];
        uint8 count;
        for(uint256 i=0;i<caps.length && remaining!=0;i++){
            uint256 n=remaining<caps[i].amount?remaining:caps[i].amount;
            owed[id][caps[i].account]=n;
            remaining-=n;
            count++;
        }
        require(remaining==0);
        // Without a report the forfeited bond restores the advance. The
        // unearned completion fee also returns to the payer.
        owed[id][t.payer]=uint256(t.principal)-d.award+(d.missed?t.fee:0);
        owed[id][t.reviewer]=d.missed?0:t.fee;
        d.outstanding=count+(owed[id][t.payer]>0?1:0)+(d.missed?0:1);
        record(id,d,Phase.Allocated);
    }
    function claim(bytes32 id,address beneficiary) external guard {
        Deal storage d=deals[id];
        uint256 amount=owed[id][beneficiary];
        require(d.phase==Phase.Allocated && amount>0);
        delete owed[id][beneficiary];
        reserved-=amount;
        move(address(this),beneficiary,amount);
        emit Paid(id,d.round,beneficiary,amount);
        if(--d.outstanding==0)record(id,d,Phase.Complete);
    }
}
