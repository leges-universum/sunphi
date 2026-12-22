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
contract DueByteEscrowV3 {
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
            keccak256("DueByte Escrow"),keccak256("3"),block.chainid,address(this)));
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
    function fundProtected(Terms calldata t,bytes[5] calldata signatures,Panel calldata group,bytes[8] calldata consents) external guard returns(bytes32 id){
        require(group.policy!=0);
        id=fundCore(t,signatures);
        bytes32 binding=keccak256(abi.encode("DueByte panel v1",group));
        address[8] memory parties=[t.payer,t.recipient,t.reviewer,t.appeal,t.substitute,group.members[0],group.members[1],group.members[2]];
        for(uint8 i=0;i<8;i++){
            require(valid(parties[i]));
            for(uint8 j=0;j<i;j++)require(parties[i]!=parties[j]);
            proof(id,1,parties[i],i+10,binding,t.fundBy,consents[i]);
        }
        panels[id]=group;
        emit PanelBound(id,group.policy,group.members);
    }
    // Two independent signatures on one report and split. No discretionary receiver.
    function panelRule(bytes32 id,uint32 round,bytes32 reason,uint128 award,uint64 until,uint8[2] calldata seats,bytes[2] calldata sig) external guard {
        Deal storage d=deals[id];
        Panel storage group=panels[id];
        require(d.phase==Phase.Challenged && d.round==round && group.policy!=0);
        require(block.timestamp>=d.appealBy+7 days && block.timestamp<until && until<=block.timestamp+7 days);
        require(reason!=0 && award<=d.terms.principal && seats[0]<seats[1] && seats[1]<3);
        bytes32 binding=keccak256(abi.encode("DueByte ruling v1",group.policy,reason,award,d.appealBy));
        for(uint8 i=0;i<2;i++)proof(id,round,group.members[seats[i]],20+seats[i],binding,until,sig[i]);
        d.report=reason;
        d.award=award;
        emit Ruling(id,round,address(this),reason);
        allocate(id,d);
    }
    function fundCore(Terms calldata t,bytes[5] calldata signatures) private returns(bytes32 id) {
        require(msg.sender==t.payer && t.commitment!=0 && t.fee>=2 && t.principal>=t.fee);
        require(block.timestamp<t.fundBy && t.reviewBy>t.fundBy && t.window>=1 days && t.window<=30 days);
        id=keccak256(abi.encode(network,address(this),address(token),t));
        Deal storage d=deals[id];
        require(d.phase==Phase.Empty);
        address[5] memory actors=[t.payer,t.recipient,t.reviewer,t.appeal,t.substitute];
        for(uint8 i=0;i<5;i++){
            require(valid(actors[i]));
            for(uint8 j=0;j<i;j++)require(actors[i]!=actors[j]);
            proof(id,1,actors[i],i,t.commitment,t.fundBy,signatures[i]);
        }
        d.terms=t;
        d.round=1;
        uint256 half=t.fee/2;
        move(t.reviewer,address(this),half);
        move(t.payer,address(this),uint256(t.principal)+t.fee);
        move(address(this),t.reviewer,half);
        reserved+=uint256(t.principal)+t.fee;
        emit Appointed(id,1,t.reviewer,t.commitment,half,half);
        record(id,d,Phase.Held);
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
    function rule(bytes32 id,uint32 round,bytes32 reason,uint128 award) external guard {
        Deal storage d=deals[id];
        require(d.phase==Phase.Challenged && d.round==round && reason!=0 && award<=d.terms.principal);
        require(msg.sender==(block.timestamp<d.appealBy?d.terms.appeal:d.terms.substitute));
        require(block.timestamp<d.appealBy+7 days);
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
        require(d.phase==Phase.Challenged && d.round==round && block.timestamp<until && until<=block.timestamp+400 days);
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
        owed[id][t.recipient]=d.award;
        // Without a report the forfeited bond restores the advance. The
        // unearned completion fee also returns to the payer.
        owed[id][t.payer]=uint256(t.principal)-d.award+(d.missed?t.fee:0);
        owed[id][t.reviewer]=d.missed?0:t.fee;
        d.outstanding=d.missed?(d.award>0?2:1):((d.award>0 && d.award<t.principal)?3:2);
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
